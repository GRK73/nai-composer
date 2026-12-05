// 7단계 emit: 후보 → Base / 캐릭터 프롬프트 / UC / 캐릭터 UC / 위치 / 설정. 명세 5.8.
//  Base 순서: 인원수 → 구도 → 장면 → 공통 행위 → 그림체 → (품질) → 문장
//  캐릭터 순서: girl|boy → 외형 → 체형 → 의상 → 자세 → 역할 → 표정 → 문장
//  각 블록은 "태그 레이어 + 줄바꿈 + 문장 레이어" (V5 하이브리드 형태)

import { v5Center } from "../geometry/derive";
import type { GeometryResult } from "../geometry/types";
import { QUALITY_TAG_HINT, V5_QUALITY_TAGS, V5_UC_PRESETS, V5_FULL_TOKEN_LIMIT } from "../api/presets";
import { DEFAULT_SETTINGS, type CharIndex, type GenSettings, type SceneRecipe } from "../model";
import { estimateTokens } from "../tokens";
import type { Collected } from "./collect";
import type {
  AssembledCharacter,
  AssembleResult,
  BaseSection,
  Candidate,
  CharSection,
  LogEntry,
  OutputBlock,
  OutputLine,
  Origin,
  Warning,
} from "./types";
import { weighted } from "./weight";
import { preciseReferences } from "./preciseReferences";

const BASE_ORDER: BaseSection[] = ["count", "camera", "scene", "action", "style", "quality"];
const CHAR_ORDER: CharSection[] = ["gender", "appearance", "body", "outfit", "pose", "role", "expression"];

export interface EmitOptions {
  /** 그림체 태그를 Base 맨 앞에 둘지 (명세 5.8: 설정으로 앞/뒤 선택). 기본 뒤 */
  styleFirst?: boolean;
  crossUcLimit?: number;
  previousGeometry?: GeometryResult["camera"];
}

export function countTags(genders: ("girl" | "boy")[]): string[] {
  const girls = genders.filter((g) => g === "girl").length;
  const boys = genders.filter((g) => g === "boy").length;
  const out: string[] = [];
  if (boys) out.push(`${boys}boy${boys > 1 ? "s" : ""}`);
  if (girls) out.push(`${girls}girl${girls > 1 ? "s" : ""}`);
  return out;
}

function render(cands: Candidate[]): string {
  const tags = cands.filter((c) => c.kind !== "sentence").map((c) => (c.kind === "raw" ? c.text : weighted(c.text, c.weight)));
  const sentences = cands.filter((c) => c.kind === "sentence").map((c) => c.text);
  const tagLayer = tags.join(", ");
  if (!sentences.length) return tagLayer;
  return tagLayer ? `${tagLayer}\n${sentences.join(" ")}` : sentences.join(" ");
}

/** 같은 블록 안 중복 태그는 첫 번째만 남기고 나머지는 흐리게 */
function dedupe(cands: Candidate[], log: LogEntry[]): Candidate[] {
  const seen = new Set<string>();
  return cands.map((c) => {
    if (c.excluded || c.kind === "sentence") return c;
    const key = c.text.toLowerCase();
    if (seen.has(key)) {
      log.push({ stage: "emit", message: `중복 태그 제외: ${c.text}`, origin: c.origin });
      return { ...c, excluded: "중복" };
    }
    seen.add(key);
    return c;
  });
}

function toLines(cands: Candidate[]): OutputLine[] {
  return cands.map((c) => ({
    text: c.kind === "tag" ? weighted(c.text, c.weight) : c.text,
    crossUcFor: c.crossUcFor,
    crossUcKey: c.crossUcFor ? c.text.trim().toLowerCase() : undefined,
    kind: c.kind,
    origin: c.origin,
    excluded: c.excluded,
  }));
}

function sortBy<S extends string>(cands: Candidate[], order: S[], sectionOf: (c: Candidate) => S): Candidate[] {
  return [...cands].sort((a, b) => {
    // 태그 → 문장 순서는 render가 나누므로 여기서는 구간 순서만
    return order.indexOf(sectionOf(a)) - order.indexOf(sectionOf(b));
  });
}

function included(candidates: Candidate[]): string {
  return render(candidates.filter((item) => !item.excluded));
}

function sheetPrompt(prompt: string, box: NonNullable<SceneRecipe["sheetLayout"]>["boxes"][number]): string {
  const divider = prompt.indexOf("\n");
  const tagLayer = divider < 0 ? prompt : prompt.slice(0, divider);
  const supplement = divider < 0 ? "" : prompt.slice(divider + 1);
  const tags = [tagLayer, ...box.addTags].filter(Boolean).join(", ");
  const sentences = [supplement, box.sentence].filter(Boolean).join(" ");
  return [tags, sentences].filter(Boolean).join("\n");
}

function sheetLines(candidates: Candidate[], box: NonNullable<SceneRecipe["sheetLayout"]>["boxes"][number]): Candidate[] {
  const behind = box.addTags.includes("from behind") && !box.addTags.includes("looking back");
  return candidates.map((candidate) => {
    const entry = candidate.entry;
    if (behind && !candidate.excluded && !candidate.pinned && entry?.facing === "front" && entry.identity !== "high") {
      return { ...candidate, excluded: "뒷모습에서 가려짐" };
    }
    return candidate;
  });
}

function budgetPriority(candidate: Candidate): number {
  if (candidate.excluded || candidate.pinned || candidate.origin.slotType === "text") return Infinity;
  if (candidate.target.field === "char" && candidate.target.section === "outfit" && candidate.entry?.identity === "low") return 0;
  if (candidate.target.field === "base" && candidate.target.section === "scene" &&
      ["하늘·날씨", "조명", "분위기·배경 처리"].includes(candidate.entry?.subcategory ?? "")) return 1;
  if (candidate.kind === "sentence") return 2;
  return Infinity;
}

export function emit(recipe: SceneRecipe, collected: Collected, extra: { warnings: Warning[]; log: LogEntry[] }, opts: EmitOptions = {}, geometry?: GeometryResult): AssembleResult {
  const warnings: Warning[] = [...collected.warnings, ...extra.warnings];
  const log: LogEntry[] = [...collected.log, ...extra.log];
  const settings: GenSettings = { ...DEFAULT_SETTINGS, ...(collected.style?.settings ?? {}), ...(recipe.settingsOverride ?? {}) };
  const cands = [...collected.candidates];

  // 인원수: 고유 인물 기준 (시트형은 같은 캐릭터 반복이라 1명)
  const sheet = recipe.sheetLayout;
  const chars = geometry ? [...collected.characters].sort((a, b) =>
    (geometry.actors[a.index]?.x ?? 0.5) - (geometry.actors[b.index]?.x ?? 0.5),
  ) : collected.characters;
  const references = preciseReferences(recipe, collected, chars, warnings, log);
  if (sheet && !chars.length) warnings.push({ kind: "placeholder", message: "시트에 반복할 캐릭터 슬롯을 켜 주세요.", origins: [] });
  cands.unshift(
    ...countTags(chars.map((c) => (c.template.model === "male" ? "boy" : "girl"))).map(
      (text): Candidate => ({ text, kind: "tag", origin: { slotId: "auto", slotType: "auto" }, target: { field: "base", section: "count" } }),
    ),
  );

  // Quality Tags (명세 5.6): 텍스트 슬롯이 켜져 있으면 이 요청에서만 끈다
  let qualityHint = settings.qualityTags;
  if (settings.qualityTags && collected.textEnabled) {
    qualityHint = false;
    warnings.push({ kind: "info", message: "텍스트 슬롯 때문에 Quality Tags를 껐어요 — `no text`가 들어 있음", origins: [] });
    log.push({ stage: "emit", message: "Quality Tags 끔 (텍스트 슬롯)" });
  }
  if (qualityHint) {
    cands.push({ text: V5_QUALITY_TAGS, kind: "raw", origin: { slotId: "auto", slotType: "auto" }, target: { field: "base", section: "quality" } });
  }

  const baseOrder: BaseSection[] = opts.styleFirst
    ? ["count", "style", "camera", "scene", "action", "quality"]
    : BASE_ORDER;

  // Base
  const baseCands = dedupe(sortBy(
    cands.filter((c) => c.target.field === "base"),
    baseOrder,
    (c) => (c.target.field === "base" ? c.target.section : "scene"),
  ), log);
  const charLists = chars.map((c) => ({ ...c, list: dedupe(sortBy(
    cands.filter((x) => x.target.field === "char" && x.target.character === c.index),
    CHAR_ORDER,
    (x) => (x.target.field === "char" ? x.target.section : "appearance"),
  ), log) }));

  const countTokens = () => estimateTokens(included(baseCands)) + charLists.reduce((total, { list }) => {
    const prompt = included(list);
    return total + (sheet ? sheet.boxes.reduce((sum, box) => sum + estimateTokens(sheetPrompt(included(sheetLines(list, box)), box)), 0) : estimateTokens(prompt));
  }, 0);
  let estimated = countTokens();
  if (estimated > V5_FULL_TOKEN_LIMIT) {
    const removable = [...baseCands, ...charLists.flatMap((c) => c.list)]
      .map((candidate) => ({ candidate, priority: budgetPriority(candidate) }))
      .filter(({ priority }) => Number.isFinite(priority))
      .sort((a, b) => a.priority - b.priority);
    const origins: Origin[] = [];
    for (const { candidate } of removable) {
      candidate.excluded = "토큰 예산";
      origins.push(candidate.origin);
      log.push({ stage: "budget", message: `토큰 예산으로 제외: ${candidate.text}`, origin: candidate.origin });
      estimated = countTokens();
      if (estimated <= V5_FULL_TOKEN_LIMIT) break;
    }
    if (origins.length) warnings.push({ kind: "budget", message: `토큰 예산에 맞추기 위해 ${origins.length}개 항목을 제외했습니다`, origins });
  }

  const blocks: OutputBlock[] = [{ key: "base", title: "Base", lines: toLines(baseCands) }];
  const base = included(baseCands);
  const characters: AssembledCharacter[] = [];
  const charPrompt = new Map<CharIndex, string>();
  for (const { index, template, list } of charLists) {
    blocks.push({ key: `char${index}`, title: `캐릭터 ${index} · ${template.name}`, lines: toLines(list) });
    charPrompt.set(index, included(list));
  }

  // UC
  let ucCands = cands.filter((c) => c.target.field === "uc");
  if (!sheet && references.some((ref) => ref.isSheet)) {
    for (const text of ["multiple views", "reference sheet"]) ucCands.push({ text, kind: "tag", origin: { slotId: "auto", slotType: "auto" }, target: { field: "uc" } });
  }
  if (settings.ucPreset !== "none") {
    ucCands.unshift({ text: V5_UC_PRESETS[settings.ucPreset], kind: "raw", origin: { slotId: "auto", slotType: "auto" }, target: { field: "uc" } });
  }
  ucCands = dedupe(ucCands, log);
  blocks.push({ key: "uc", title: "UC", lines: toLines(ucCands) });
  const uc = render(ucCands.filter((c) => !c.excluded));

  const charUc = new Map<CharIndex, string>();
  for (const c of chars) {
    const list = dedupe(cands.filter((x) => x.target.field === "charUc" && x.target.character === c.index), log);
    blocks.push({ key: `charUc${c.index}`, title: `캐릭터 ${c.index} UC`, lines: toLines(list) });
    charUc.set(c.index, render(list.filter((x) => !x.excluded)));
  }

  // 캐릭터 박스와 위치
  let useCoords = false;
  if (sheet && chars[0]) {
    const c = charLists[0];
    useCoords = true;
    for (const [index, box] of sheet.boxes.entries()) {
      const lines = sheetLines(c.list, box);
      const prompt = sheetPrompt(included(lines), box);
      const origin: Origin = { slotId: "auto", slotType: "auto", character: c.index };
      const extras: OutputLine[] = box.addTags.map((text) => ({ text, origin, kind: "tag" }));
      if (box.sentence) extras.push({ text: box.sentence, origin, kind: "sentence" });
      blocks.push({ key: `sheet${index}`, title: `시트 ${index + 1}칸`, copyText: prompt, lines: [...toLines(lines), ...extras] });
      characters.push({ index: c.index, prompt, uc: charUc.get(c.index) ?? "", center: { x: box.x, y: box.y } });
    }
  } else {
    useCoords = !!geometry;
    for (const c of chars) {
      const actor = geometry?.actors[c.index];
      characters.push({ index: c.index, prompt: charPrompt.get(c.index) ?? "", uc: charUc.get(c.index) ?? "",
        ...(actor ? { center: v5Center(actor) } : {}) });
    }
  }

  if (estimated > V5_FULL_TOKEN_LIMIT) {
    warnings.push({ kind: "budget", message: `토큰 추정치 ${estimated}가 한도 ${V5_FULL_TOKEN_LIMIT}를 넘습니다`, origins: [] });
  }
  log.push({ stage: "emit", message: `Base ${baseCands.length}줄, 캐릭터 ${characters.length}박스` });

  return {
    geometry,
    request: {
      base,
      uc,
      characters,
      useCoords,
      references,
      settings,
      qualityHint,
      ucPresetHint: settings.ucPreset,
    },
    blocks,
    warnings,
    log,
    tokens: { estimated, limit: V5_FULL_TOKEN_LIMIT },
  };
}

export { QUALITY_TAG_HINT };
