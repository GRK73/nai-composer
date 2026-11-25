// 테스트용 레시피·템플릿 만들기 (테스트 파일에서만 import)

import { tagDb } from "../data/loadTagDb";
import {
  DEFAULT_SETTINGS,
  RECIPE_SCHEMA_VERSION,
  type CharacterTemplate,
  type SceneRecipe,
  type SelectedTag,
  type Slot,
  type StylePreset,
} from "./model";

export const db = tagDb;

/** 태그 이름 → SelectedTag (테스트 가독성용) */
export function t(tag: string, extra: Partial<SelectedTag> = {}): SelectedTag {
  const e = db.entries.find((x) => x.tag === tag);
  if (!e) throw new Error(`테스트 태그가 DB에 없음: ${tag}`);
  return { entryId: e.id, ...extra };
}

export function character(name: string, over: Partial<CharacterTemplate> = {}): CharacterTemplate {
  return {
    id: `tpl_${name}`,
    name,
    model: "female",
    palette: [],
    appearance: [],
    appearanceSentences: [],
    body: { preset: "", sliders: {}, tags: [], height: { step: "normal", fine: 0 } },
    baseOutfit: { name: "기본", parts: {}, wearState: [] },
    outfitSets: [],
    characterUC: [],
    references: [],
    notes: {},
    refSyncHash: "",
    ...over,
  };
}

export function style(over: Partial<StylePreset> = {}): StylePreset {
  return { id: "sty", name: "그림체", tags: [], uc: "", styleRefs: [], settings: DEFAULT_SETTINGS, sampleImages: [], ...over };
}

const snap = <T,>(id: string, data: T) => ({ sourceId: id, sourceUpdatedAt: "2026-11-25", data });

export function recipe(slots: Slot[], over: Partial<SceneRecipe> = {}): SceneRecipe {
  return { schemaVersion: RECIPE_SCHEMA_VERSION, id: "r1", name: "테스트", slots, ...over };
}

export const slot = {
  style: (s: StylePreset): Slot => ({ id: "s_style", type: "style", enabled: true, locked: false, source: snap(s.id, s) }),
  char: (index: 1 | 2, c: CharacterTemplate): Slot => ({ id: `s_c${index}`, type: "character", index, enabled: true, locked: false, source: snap(c.id, c) }),
  scene: (tags: SelectedTag[], sentences: string[] = []): Slot => ({ id: "s_scene", type: "scene", enabled: true, locked: false, tags, sentences }),
  comp: (tags: SelectedTag[]): Slot => ({ id: "s_comp", type: "composition", enabled: true, locked: false, pins: [], removed: [], picks: {}, tags }),
  expr: (per: Partial<Record<1 | 2, SelectedTag[]>>): Slot => ({ id: "s_expr", type: "expression", enabled: true, locked: false, perCharacter: per }),
};
