// 캐릭터 빌더 상태 (명세 5.1): 편집 중인 템플릿 초안 + 단계

import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { BODY_PRESETS } from "../core/body";
import { eyeColor, hairColor, itemColorName } from "../core/color";
import type { CharacterTemplate, OutfitPart, SelectedTag, TagEntry } from "../core/model";
import { entryIdOf } from "../core/tagdb";
import { tagDb } from "../data/loadTagDb";
import { newId } from "../lib/repo";
import { useLibrary } from "./library";
import { OUTFIT_PART_OF } from "../core/outfit";

export type BuilderStep = 1 | 2 | 3 | 4 | 5 | 6;

export const STEPS: { step: BuilderStep; label: string }[] = [
  { step: 1, label: "외형" },
  { step: 2, label: "체형" },
  { step: 3, label: "기본 의상" },
  { step: 4, label: "레퍼런스" },
  { step: 5, label: "캐릭터 UC" },
  { step: 6, label: "메모·성격·말투" },
];

/** HEX 입력이 관리하는 하위 분류 (색을 바꾸면 여기 든 선택은 새로 계산) */
const COLOR_SUBS = new Set(["머리색", "머리색 효과", "눈 색"]);

export function blankTemplate(model: CharacterTemplate["model"] = "female"): CharacterTemplate {
  return {
    id: newId("char"),
    name: "새 캐릭터",
    model,
    palette: [],
    appearance: [],
    appearanceSentences: [],
    body: { preset: "", sliders: model === "female" ? { breasts: 2 } : {}, tags: [], height: { step: "normal", fine: 0 } },
    baseOutfit: { name: "기본", parts: {}, wearState: [] },
    outfitSets: [],
    characterUC: [],
    references: [],
    notes: {},
    refSyncHash: "",
  };
}

/** 고른 항목이 들어갈 목록 */
function listFor(t: CharacterTemplate, entry: TagEntry): SelectedTag[] | undefined {
  if (entry.category === "appearance") return t.appearance;
  if (entry.category === "body") return t.body.tags;
  if (entry.category === "outfit") {
    const part = OUTFIT_PART_OF[entry.subcategory] ?? "other";
    if (part === "wear") return t.baseOutfit.wearState;
    return (t.baseOutfit.parts[part as OutfitPart] ??= []);
  }
  return undefined;
}

function allOutfit(t: CharacterTemplate): SelectedTag[] {
  return [...(Object.values(t.baseOutfit.parts).flat() as SelectedTag[]), ...t.baseOutfit.wearState];
}

/** HEX 색 → 외형 목록의 색 태그와 보충 문장 다시 계산 */
function applyColors(t: CharacterTemplate) {
  t.appearance = t.appearance.filter((s) => !COLOR_SUBS.has(tagDb.lookup(s.entryId)?.subcategory ?? ""));
  const pronoun = t.model === "male" ? "His" : "Her";
  const sentences: string[] = [];
  const add = (tags: string[]) => {
    for (const tag of tags) {
      const id = entryIdOf("appearance", tag);
      if (tagDb.lookup(id) && !t.appearance.some((s) => s.entryId === id)) t.appearance.push({ entryId: id });
    }
  };
  const hair = t.colors?.hair ? hairColor(t.colors.hair, pronoun) : null;
  if (hair) {
    add(hair.tags);
    sentences.push(...hair.sentences);
  }
  const eyes = t.colors?.eyes ? eyeColor(t.colors.eyes.hex, pronoun) : null;
  if (eyes) {
    add(eyes.tags);
    sentences.push(...eyes.sentences);
  }
  if (t.colors) t.colors.sentences = sentences;
}

/** 남은 HEX 입력으로 보충 문장만 다시 만든다 (태그는 건드리지 않음) */
function refreshColorSentences(t: CharacterTemplate) {
  if (!t.colors) return;
  const pronoun = t.model === "male" ? "His" : "Her";
  t.colors.sentences = [
    ...(t.colors.hair ? hairColor(t.colors.hair, pronoun)?.sentences ?? [] : []),
    ...(t.colors.eyes ? eyeColor(t.colors.eyes.hex, pronoun)?.sentences ?? [] : []),
  ];
}

interface CharacterState {
  draft: CharacterTemplate;
  step: BuilderStep;
  /** 저장된 뒤 고친 것이 있는가 */
  dirty: boolean;
  message: string | null;

  setStep: (s: BuilderStep) => void;
  newDraft: (model?: CharacterTemplate["model"]) => void;
  open: (t: CharacterTemplate) => void;
  update: (fn: (t: CharacterTemplate) => void) => void;
  toggleTag: (entry: TagEntry) => void;
  isSelected: (entry: TagEntry) => boolean;
  changeSelected: (entryId: string, patch: Partial<SelectedTag>) => void;
  removeSelected: (entryId: string) => void;
  setModel: (m: CharacterTemplate["model"]) => void;
  setHair: (hair: NonNullable<CharacterTemplate["colors"]>["hair"] | undefined) => void;
  setEyes: (hex: string | undefined) => void;
  applyPreset: (presetId: string) => void;
  saveOutfitSet: (name: string) => void;
  loadOutfitSet: (name: string) => void;
  removeOutfitSet: (name: string) => void;
  save: () => Promise<void>;
  duplicate: () => void;
}

export const useCharacter = create<CharacterState>()(
  immer((set, get) => {
    const edit = (fn: (t: CharacterTemplate) => void) =>
      set((s) => {
        fn(s.draft as CharacterTemplate);
        s.dirty = true;
        s.message = null;
      });
    return {
      draft: blankTemplate(),
      step: 1,
      dirty: false,
      message: null,

      setStep: (step) => set((s) => void (s.step = step)),
      newDraft: (model = "female") =>
        set((s) => {
          s.draft = blankTemplate(model);
          s.step = 1;
          s.dirty = false;
          s.message = null;
        }),
      open: (t) =>
        set((s) => {
          s.draft = structuredClone(t);
          s.dirty = false;
          s.message = null;
        }),
      update: edit,
      toggleTag: (entry) =>
        edit((t) => {
          const list = listFor(t, entry);
          if (!list) return;
          const at = list.findIndex((x) => x.entryId === entry.id);
          if (at >= 0) {
            list.splice(at, 1);
            return;
          }
          if (entry.exclusive) {
            for (let i = list.length - 1; i >= 0; i--) {
              const o = tagDb.lookup(list[i].entryId);
              if (o && o.category === entry.category && o.subcategory === entry.subcategory) list.splice(i, 1);
            }
          }
          list.push({ entryId: entry.id });
          // 머리색·눈 색 칩을 직접 고르면 HEX 입력보다 우선 → 그 HEX와 거기서 나온 효과 태그·문장을 지운다
          if (entry.subcategory === "머리색" && t.colors?.hair) {
            delete t.colors.hair;
            t.appearance = t.appearance.filter((s) => tagDb.lookup(s.entryId)?.subcategory !== "머리색 효과");
            refreshColorSentences(t);
          }
          if (entry.subcategory === "눈 색" && t.colors?.eyes) {
            delete t.colors.eyes;
            refreshColorSentences(t);
          }
        }),
      isSelected: (entry) => {
        const t = get().draft;
        const pool = entry.category === "appearance" ? t.appearance : entry.category === "body" ? t.body.tags : allOutfit(t);
        return pool.some((x) => x.entryId === entry.id);
      },
      changeSelected: (entryId, patch) =>
        edit((t) => {
          const entry = tagDb.lookup(entryId);
          if (!entry) return;
          const sel = listFor(t, entry)?.find((x) => x.entryId === entryId);
          if (sel) Object.assign(sel, patch);
        }),
      removeSelected: (entryId) =>
        edit((t) => {
          const entry = tagDb.lookup(entryId);
          if (!entry) return;
          const list = listFor(t, entry);
          const at = list?.findIndex((x) => x.entryId === entryId) ?? -1;
          if (list && at >= 0) list.splice(at, 1);
        }),
      setModel: (m) =>
        edit((t) => {
          t.model = m;
          if (m === "male") delete t.body.sliders.breasts;
          else if (t.body.sliders.breasts === undefined) t.body.sliders.breasts = 2;
          refreshColorSentences(t); // 대명사(Her/His)가 바뀜
        }),
      setHair: (hair) =>
        edit((t) => {
          t.colors ??= { sentences: [] };
          if (hair) t.colors.hair = hair;
          else delete t.colors.hair;
          applyColors(t);
        }),
      setEyes: (hex) =>
        edit((t) => {
          t.colors ??= { sentences: [] };
          if (hex) t.colors.eyes = { hex };
          else delete t.colors.eyes;
          applyColors(t);
        }),
      applyPreset: (presetId) =>
        edit((t) => {
          const p = BODY_PRESETS.find((x) => x.id === presetId);
          if (!p) return;
          const prev = BODY_PRESETS.find((x) => x.id === t.body.preset);
          // 이전 프리셋이 넣은 태그만 빼고, 직접 고른 태그는 남긴다
          const prevIds = new Set((prev?.tags[t.model] ?? []).map((tag) => entryIdOf("body", tag)));
          t.body.tags = t.body.tags.filter((s) => !prevIds.has(s.entryId));
          for (const tag of p.tags[t.model] ?? []) {
            const id = entryIdOf("body", tag);
            if (tagDb.lookup(id) && !t.body.tags.some((s) => s.entryId === id)) t.body.tags.push({ entryId: id });
          }
          t.body.preset = p.id;
          if (t.model === "female" && p.breasts !== undefined) t.body.sliders.breasts = p.breasts;
          if (p.height) t.body.height = { step: p.height, fine: 0 };
        }),
      saveOutfitSet: (name) =>
        edit((t) => {
          const n = name.trim() || `착장 ${t.outfitSets.length + 1}`;
          const set = { ...structuredClone(t.baseOutfit), name: n };
          t.outfitSets = [...t.outfitSets.filter((s) => s.name !== n), set];
        }),
      loadOutfitSet: (name) =>
        edit((t) => {
          const s = t.outfitSets.find((x) => x.name === name);
          if (s) t.baseOutfit = { ...structuredClone(s), name: "기본" };
        }),
      removeOutfitSet: (name) => edit((t) => void (t.outfitSets = t.outfitSets.filter((s) => s.name !== name))),
      save: async () => {
        try {
          const row = await useLibrary.getState().saveCharacter(structuredClone(get().draft));
          set((s) => {
            s.dirty = false;
            s.message = `저장했습니다 (${new Date(row.updatedAt).toLocaleTimeString()})`;
          });
        } catch (e) {
          set((s) => void (s.message = `저장 실패: ${e}`));
        }
      },
      duplicate: () =>
        set((s) => {
          s.draft = { ...structuredClone(s.draft as CharacterTemplate), id: newId("char"), name: `${s.draft.name} 복사본` };
          s.dirty = true;
          s.message = "복사본을 만들었습니다. 저장하면 새 템플릿이 됩니다.";
        }),
    };
  }),
);

/** 팔레트 색 → 의상 색 선택지 (이름, 기본 색 이름) */
export function paletteColorOptions(t: CharacterTemplate): { label: string; color: string }[] {
  return t.palette
    .map((p) => ({ label: p.name || p.hex, color: itemColorName(p.hex) ?? "" }))
    .filter((p) => p.color);
}
