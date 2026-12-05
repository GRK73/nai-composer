// 1단계 collect: 슬롯 → 태그 후보 (출처 슬롯·캐릭터·가중치 포함). 명세 5.8.

import {
  isPlaceholder,
  type CharIndex,
  type CharacterTemplate,
  type OutfitPart,
  type SceneRecipe,
  type SelectedTag,
  type Slot,
  type StylePreset,
  type TagEntry,
} from "../model";
import { resolveOutfit } from "../outfit";
import { breastTag } from "../body";
import { entryIdOf } from "../tagdb";
import type { Candidate, CharSection, LogEntry, Origin, Warning } from "./types";

export type TagLookup = (entryId: string) => TagEntry | undefined;

/** "raw:" 접두어 = 태그 DB 밖의 자유 입력 태그 (검사기는 따로 돈다) */
export const RAW_PREFIX = "raw:";

const OUTFIT_ORDER: OutfitPart[] = ["headwear", "outer", "top", "collar", "bottom", "waist", "legwear", "shoes", "jewelry", "other"];

export interface Collected {
  candidates: Candidate[];
  warnings: Warning[];
  log: LogEntry[];
  /** 장면에 들어간 캐릭터 (슬롯 순서) */
  characters: { index: CharIndex; slotId: string; template: CharacterTemplate }[];
  style?: StylePreset;
  styleSlotId?: string;
  textEnabled: boolean;
  japaneseText: boolean;
}

function tagText(sel: SelectedTag, entry: TagEntry | undefined): string | undefined {
  if (sel.entryId.startsWith(RAW_PREFIX)) return sel.entryId.slice(RAW_PREFIX.length).trim() || undefined;
  if (!entry) return undefined;
  if (sel.color && entry.colorable) return `${sel.color} ${entry.tag}`;
  return entry.tag;
}

/** 머리색 태그에서 "the red-haired girl" 같은 지칭어를 만든다 (다인원 문장용) */
export function describeCharacter(template: CharacterTemplate, lookup: TagLookup): string {
  const noun = template.model === "male" ? "boy" : "girl";
  for (const sel of template.appearance) {
    const e = lookup(sel.entryId);
    if (e && e.subcategory === "머리색") {
      const color = e.tag.replace(/ hair$/, "");
      if (color && color !== e.tag) return `the ${color}-haired ${noun}`;
    }
  }
  return `the ${noun}`;
}

/** 키 단계 → 태그·문장 (명세 5.1.3) */
export function heightTags(t: CharacterTemplate): { tag?: string; sentence?: string } {
  const step = t.body.height?.step ?? "normal";
  if (t.model === "female") {
    if (step === "short") return { tag: "petite" };
    if (step === "tall") return { tag: "tall female" };
    return {};
  }
  if (step === "short") return { sentence: "He is short for a man." };
  if (step === "tall") return { tag: "tall" };
  return {};
}

/** 고른 순서가 아니라 카탈로그 순서로 (외형: 머리 길이 → 스타일 → 앞머리 → 색 → 눈 …). 자유 입력은 뒤로 */
function byCatalog(list: SelectedTag[], lookup: TagLookup): SelectedTag[] {
  const ord = (s: SelectedTag) => lookup(s.entryId)?.order ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => ord(a) - ord(b));
}

/** 역할 접두어 (V5 상호작용 문법) */
export const ROLE_PREFIX = { source: "source#", target: "target#", mutual: "mutual#" } as const;

function placeCompositionTag(
  sel: SelectedTag,
  origin: Origin,
  out: Collected,
  lookup: TagLookup,
  pushSel: (sel: SelectedTag, origin: Origin, target: Candidate["target"]) => void,
  push: (c: Candidate) => void,
) {
  const entry = lookup(sel.entryId);
  const present = (i: CharIndex) => out.characters.some((c) => c.index === i);
  const charTarget = (i: CharIndex) => ({ field: "char" as const, character: i, section: "role" as const });
  const two = present(1) && present(2);
  const assign = sel.assign;

  // 개인 자세: 캐릭터 프롬프트로 (지정 없으면 첫 캐릭터)
  if (entry?.category === "pose" && !entry.interaction) {
    const wanted = assign === "c2" ? 2 : assign === "c1" ? 1 : undefined;
    const c = (wanted && out.characters.find((x) => x.index === wanted)) || out.characters[0];
    if (c) pushSel(sel, { ...origin, character: c.index }, { field: "char", character: c.index, section: "pose" });
    return;
  }
  if (entry?.category !== "action" && !entry?.interaction) {
    pushSel(sel, origin, { field: "base", section: "camera" });
    return;
  }

  // 행위·2인 체위
  if ((assign === "c1" || assign === "c2") && present(assign === "c1" ? 1 : 2)) {
    const i: CharIndex = assign === "c1" ? 1 : 2;
    pushSel(sel, { ...origin, character: i }, charTarget(i));
    return;
  }
  pushSel(sel, origin, { field: "base", section: "action" });
  if (!two || !entry.interaction || !assign || assign === "base" || assign === "c1" || assign === "c2") return;
  const text = sel.color && entry.colorable ? `${sel.color} ${entry.tag}` : entry.tag;
  const role = (i: CharIndex, prefix: string) =>
    push({ text: `${prefix}${text}`, kind: "tag", entry, weight: sel.weight, pinned: sel.pinned, origin: { ...origin, character: i }, target: charTarget(i) });
  if (assign === "mutual") {
    role(1, ROLE_PREFIX.mutual);
    role(2, ROLE_PREFIX.mutual);
  } else {
    const [src, dst]: [CharIndex, CharIndex] = assign === "c1>c2" ? [1, 2] : [2, 1];
    role(src, ROLE_PREFIX.source);
    role(dst, ROLE_PREFIX.target);
  }
}

export function collect(recipe: SceneRecipe, lookup: TagLookup): Collected {
  const out: Collected = { candidates: [], warnings: [], log: [], characters: [], textEnabled: false, japaneseText: false };
  const slots = recipe.slots.filter((s) => s.enabled);

  const push = (c: Candidate) => out.candidates.push(c);
  const pushSel = (sel: SelectedTag, origin: Origin, target: Candidate["target"]) => {
    const entry = sel.entryId.startsWith(RAW_PREFIX) ? undefined : lookup(sel.entryId);
    const text = tagText(sel, entry);
    if (!text) {
      out.warnings.push({ kind: "unknown-tag", message: `태그 DB에 없는 항목: ${sel.entryId}`, origins: [origin] });
      return;
    }
    push({ text, kind: "tag", entry, weight: sel.weight, pinned: sel.pinned, origin, target });
  };

  // 그림체
  for (const slot of slots) {
    if (slot.type !== "style") continue;
    if (isPlaceholder(slot.source)) {
      out.warnings.push({ kind: "placeholder", message: `빈 자리가 채워지지 않았습니다: ${slot.source.placeholder}`, origins: [{ slotId: slot.id, slotType: "style" }] });
      continue;
    }
    const preset = slot.source.data;
    out.style = preset;
    out.styleSlotId = slot.id;
    const origin: Origin = { slotId: slot.id, slotType: "style" };
    for (const sel of preset.tags) pushSel(sel, origin, { field: "base", section: "style" });
    if (preset.rawStyle?.trim()) push({ text: preset.rawStyle.trim(), kind: "raw", origin, target: { field: "base", section: "style" } });
    if (preset.uc.trim()) push({ text: preset.uc.trim(), kind: "raw", origin, target: { field: "uc" } });
  }

  // 캐릭터 (슬롯 순서 = 3D 위치가 없을 때의 C1·C2 순서)
  for (const slot of slots) {
    if (slot.type !== "character") continue;
    if (recipe.sheetLayout && slot.index !== recipe.sheetLayout.character) continue;
    if (isPlaceholder(slot.source)) {
      out.warnings.push({ kind: "placeholder", message: `빈 자리가 채워지지 않았습니다: ${slot.source.placeholder}`, origins: [{ slotId: slot.id, slotType: "character", character: slot.index }] });
      continue;
    }
    if (out.characters.length >= 2) {
      out.warnings.push({ kind: "info", message: "캐릭터는 최대 2명입니다. 세 번째부터는 무시합니다.", origins: [{ slotId: slot.id, slotType: "character" }] });
      continue;
    }
    out.characters.push({ index: slot.index, slotId: slot.id, template: slot.source.data });
  }

  const outfitSlot = slots.find((s): s is Extract<Slot, { type: "outfit" }> => s.type === "outfit");
  const exprSlot = slots.find((s): s is Extract<Slot, { type: "expression" }> => s.type === "expression");

  for (const { index, slotId, template } of out.characters) {
    const origin: Origin = { slotId, slotType: "character", character: index };
    const to = (section: CharSection) => ({ field: "char" as const, character: index, section });
    push({ text: template.model === "male" ? "boy" : "girl", kind: "tag", origin, target: to("gender") });
    for (const sel of byCatalog(template.appearance, lookup)) pushSel(sel, origin, to("appearance"));
    for (const s of template.appearanceSentences) if (s.trim()) push({ text: s.trim(), kind: "sentence", origin, target: to("appearance") });
    for (const s of template.colors?.sentences ?? []) if (s.trim()) push({ text: s.trim(), kind: "sentence", origin, target: to("appearance") });
    const breast = breastTag(template);
    if (breast) pushSel({ entryId: entryIdOf("body", breast.tag), weight: breast.weight }, origin, to("body"));
    for (const sel of byCatalog(template.body.tags, lookup)) pushSel(sel, origin, to("body"));
    const h = heightTags(template);
    if (h.tag) push({ text: h.tag, kind: "tag", origin, target: to("body") });
    if (h.sentence) push({ text: h.sentence, kind: "sentence", origin, target: to("body") });

    // 의상: 템플릿 기본 의상 + 이 장면 덮어쓰기
    const ov = outfitSlot?.perCharacter[index];
    const outfitOrigin: Origin = ov ? { slotId: outfitSlot!.id, slotType: "outfit", character: index } : origin;
    const { parts, wearState, missingSet } = resolveOutfit(template, ov);
    if (missingSet) out.warnings.push({ kind: "info", message: `착장 세트를 찾지 못해 기본 의상을 씁니다: ${ov?.setName}`, origins: [outfitOrigin] });
    for (const part of OUTFIT_ORDER) {
      const source = ov?.parts?.[part] || (ov?.start === "set" && !missingSet) ? outfitOrigin : origin;
      for (const sel of byCatalog(parts[part] ?? [], lookup)) pushSel(sel, source, to("outfit"));
    }
    for (const sel of wearState) pushSel(sel, ov?.wearState || (ov?.start === "set" && !missingSet) ? outfitOrigin : origin, to("outfit"));

    for (const sel of exprSlot?.perCharacter[index] ?? []) {
      pushSel(sel, { slotId: exprSlot!.id, slotType: "expression", character: index }, to("expression"));
    }
    for (const uc of template.characterUC) {
      if (uc.trim()) push({ text: uc.trim(), kind: "raw", origin, target: { field: "charUc", character: index } });
    }
  }

  // 장면
  for (const slot of slots) {
    if (slot.type !== "scene") continue;
    const origin: Origin = { slotId: slot.id, slotType: "scene" };
    for (const sel of slot.tags) pushSel(sel, origin, { field: "base", section: "scene" });
    for (const s of slot.sentences) if (s.trim()) push({ text: s.trim(), kind: "sentence", origin, target: { field: "base", section: "scene" } });
  }

  // 구도·자세·행위 (직접 고른 태그). 2인이면 칩마다 넣을 곳·역할을 고를 수 있다 (명세 5.4.4)
  for (const slot of slots) {
    if (slot.type !== "composition" || recipe.sheetLayout) continue;
    const origin: Origin = { slotId: slot.id, slotType: "composition" };
    for (const sel of slot.tags) placeCompositionTag(sel, origin, out, lookup, pushSel, push);
  }

  // 텍스트·말풍선 (명세 5.6)
  for (const slot of slots) {
    if (slot.type !== "text" || recipe.sheetLayout || slot.bubbles.length === 0) continue;
    out.textEnabled = true;
    const origin: Origin = { slotId: slot.id, slotType: "text" };
    const langs = new Set(slot.bubbles.map((b) => b.language));
    push({ text: "text", kind: "tag", origin, target: { field: "base", section: "scene" } });
    for (const l of langs) push({ text: `${l} text`, kind: "tag", origin, target: { field: "base", section: "scene" } });
    push({ text: "speech bubble", kind: "tag", origin, target: { field: "base", section: "scene" } });
    if (langs.has("japanese")) {
      out.japaneseText = true;
      push({ text: "ふりがな, ルビ", kind: "raw", origin, target: { field: "uc" } });
    }
    for (const b of slot.bubbles) {
      const words = b.text.replace(/"/g, "'").trim();
      if (!words) continue;
      const speaker = out.characters.find((c) => c.index === b.speaker);
      const who = speaker ? describeCharacter(speaker.template, lookup) : "someone";
      const where = b.placement?.trim() ? ` ${b.placement.trim()}` : "";
      const sentence = `${who.charAt(0).toUpperCase()}${who.slice(1)} says "${words}" in a speech bubble${where}.`;
      push({ text: sentence, kind: "sentence", origin: { ...origin, character: speaker?.index }, target: { field: "base", section: "scene" } });
    }
  }

  out.log.push({ stage: "collect", message: `후보 ${out.candidates.length}개, 캐릭터 ${out.characters.length}명` });
  return out;
}
