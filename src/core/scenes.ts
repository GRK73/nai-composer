import {
  DEFAULT_SETTINGS, RECIPE_SCHEMA_VERSION, isPlaceholder, type CharIndex, type CharacterTemplate,
  type ScenePlaceholder, type SceneRecipe, type SceneTemplate, type Slot, type Snapshot, type StylePreset,
} from "./model";
import { entryIdOf } from "./tagdb";
import { configureExpressionSheet, configureTurnaround } from "./sheets";

function blankCharacter(index: CharIndex): CharacterTemplate {
  return {
    id: `tmp_char_${index}`,
    name: `캐릭터 ${index}`,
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
  };
}

function blankStyle(): StylePreset {
  return { id: "tmp_style", name: "기본 그림체", tags: [], rawStyle: "", uc: "", styleRefs: [], settings: { ...DEFAULT_SETTINGS }, sampleImages: [] };
}

const snap = <T,>(id: string, data: T) => ({ sourceId: id, sourceUpdatedAt: "", data });

export function defaultRecipe(id = `recipe_${crypto.randomUUID()}`): SceneRecipe {
  const base = { enabled: true, locked: false };
  return {
    schemaVersion: RECIPE_SCHEMA_VERSION,
    id,
    name: "새 장면",
    slots: [
      { id: "slot_style", type: "style", ...base, source: snap("tmp_style", blankStyle()) },
      { id: "slot_c1", type: "character", index: 1, ...base, source: snap("tmp_char_1", blankCharacter(1)) },
      { id: "slot_c2", type: "character", index: 2, ...base, enabled: false, source: snap("tmp_char_2", blankCharacter(2)) },
      { id: "slot_scene", type: "scene", ...base, tags: [], sentences: [] },
      { id: "slot_comp", type: "composition", ...base, pins: [], removed: [], picks: {}, tags: [] },
      { id: "slot_outfit", type: "outfit", ...base, perCharacter: {} },
      { id: "slot_expr", type: "expression", ...base, perCharacter: {} },
      { id: "slot_text", type: "text", ...base, bubbles: [] },
    ],
  };
}

export function snapshot<T extends { id: string }>(row: { data: T; updatedAt: string }): Snapshot<T> {
  return { sourceId: row.data.id, sourceUpdatedAt: row.updatedAt, data: structuredClone(row.data) };
}

export function isSourceSlot(slot: Slot): slot is Extract<Slot, { type: "style" | "character" }> {
  return slot.type === "style" || slot.type === "character";
}

export function pendingPlaceholders(recipe: SceneRecipe): boolean {
  return recipe.slots.filter(isSourceSlot).some((slot) => isPlaceholder(slot.source));
}

export function makeSceneTemplate(recipe: SceneRecipe, id = `template_${crypto.randomUUID()}`): SceneTemplate {
  const now = new Date().toISOString();
  return {
    schemaVersion: RECIPE_SCHEMA_VERSION, id, name: recipe.name, builtIn: false, hidden: false, order: 0,
    recipe: structuredClone(recipe),
    placeholders: recipe.slots.filter(isSourceSlot).flatMap((slot) =>
      slot.enabled && (slot.type === "style" || !recipe.sheetLayout || slot.index === recipe.sheetLayout.character)
        ? [{ key: slot.id, kind: slot.type }] : [],
    ),
    createdAt: now,
    updatedAt: now,
  };
}

export function prepareSceneTemplate(template: SceneTemplate, fixedRecipe: SceneRecipe, placeholders: ScenePlaceholder[]): SceneTemplate {
  const recipe = structuredClone(template.recipe);
  recipe.name = template.name;
  delete recipe.fromTemplate;
  for (const slot of recipe.slots.filter(isSourceSlot)) {
    const placeholder = placeholders.find((p) => p.key === slot.id && p.kind === slot.type);
    if (placeholder) {
      slot.source = { placeholder: placeholder.key };
    } else if (isPlaceholder(slot.source)) {
      const fixed = fixedRecipe.slots.find((s) => s.id === slot.id);
      if (slot.type === "style" && fixed?.type === "style" && !isPlaceholder(fixed.source)) slot.source = structuredClone(fixed.source);
      if (slot.type === "character" && fixed?.type === "character" && !isPlaceholder(fixed.source)) slot.source = structuredClone(fixed.source);
      if (isPlaceholder(slot.source)) throw new Error("고정할 슬롯에 캐릭터 또는 그림체를 넣어 주세요.");
    }
  }
  return { ...template, recipe, placeholders: structuredClone(placeholders) };
}

export type SceneFills = {
  character: Record<string, Snapshot<CharacterTemplate>>;
  style: Record<string, Snapshot<StylePreset>>;
};

export function fillSceneTemplate(template: SceneTemplate, fills: SceneFills, id = `recipe_${crypto.randomUUID()}`): SceneRecipe {
  const recipe = structuredClone(template.recipe);
  recipe.id = id;
  recipe.name = template.name;
  recipe.fromTemplate = template.name;
  for (const slot of recipe.slots.filter(isSourceSlot)) {
    if (!isPlaceholder(slot.source)) continue;
    const key = slot.source.placeholder;
    if (slot.type === "character" && fills.character[key]) {
      const source = fills.character[key];
      const model = template.placeholders.find((p) => p.key === key)?.model;
      if (model && model !== source.data.model) throw new Error("빈 자리에 지정된 캐릭터 모델을 골라 주세요.");
      slot.source = structuredClone(source);
      slot.locked = true;
    }
    if (slot.type === "style") {
      const source = fills.style[key];
      if (source) slot.source = structuredClone(source);
      else if (template.builtIn) {
        const style = blankStyle();
        slot.source = snap(style.id, style);
      }
    }
  }
  if (pendingPlaceholders(recipe)) throw new Error("모든 빈 자리를 먼저 채워 주세요.");
  return recipe;
}

export function createReferenceSheet(character: CharacterTemplate, style?: StylePreset): SceneRecipe {
  const recipe = defaultRecipe();
  recipe.name = `${character.name} 레퍼런스 시트`;
  configureTurnaround(recipe);
  const model = recipe.slots.find((slot) => slot.type === "character" && slot.index === 1);
  const styleSlot = recipe.slots.find((slot) => slot.type === "style");
  if (model?.type === "character") model.source = snapshot({ data: character, updatedAt: "" });
  if (style && styleSlot?.type === "style") styleSlot.source = snapshot({ data: style, updatedAt: "" });
  return recipe;
}

function builtIn(
  key: string, name: string, description: string, order: number, configure: (recipe: SceneRecipe) => void,
): SceneTemplate {
  const id = `builtin_${key}`;
  const recipe = defaultRecipe(id);
  recipe.name = name;
  configure(recipe);
  const template = makeSceneTemplate(recipe, id);
  return prepareSceneTemplate(
    { ...template, builtIn: true, order, description, createdAt: "2026-12-05", updatedAt: "2026-12-05" },
    recipe, template.placeholders,
  );
}

function configureAdultStages(recipe: SceneRecipe) {
  const second = recipe.slots.find((slot) => slot.type === "character" && slot.index === 2);
  if (second) second.enabled = true;
  recipe.variation = {
    seeds: [],
    axes: [
      // 전: 키스·애무 → 중: 성교 → 후: 여운. 2인 행위는 source#/target#/mutual# 역할을 붙인다
      { slotId: "slot_comp", group: "stage", options: [
        [{ entryId: entryIdOf("action", "french kiss"), assign: "mutual" }, { entryId: entryIdOf("action", "groping"), assign: "c1>c2" }],
        [{ entryId: entryIdOf("action", "sex"), assign: "c1>c2" }],
        [{ entryId: entryIdOf("action", "after sex") }, { entryId: entryIdOf("action", "cuddling"), assign: "mutual" }],
      ] },
      { slotId: "slot_expr", character: 2, group: "stage", options: ["light blush", "heavy breathing", "half-closed eyes"].map((tag) => [{ entryId: entryIdOf("expression", tag) }]) },
      { slotId: "slot_outfit", character: 2, group: "stage", options: [[{ entryId: entryIdOf("outfit", "partially unbuttoned") }], [{ entryId: entryIdOf("outfit", "partially undressed") }], [{ entryId: entryIdOf("outfit", "nude") }]] },
    ],
  };
}

export const builtInTemplates = [
  builtIn("adult_stages", "성인 장면 단계", "두 캐릭터의 외형·시드를 고정하고 전·중·후의 행위·표정·착용 상태를 바꾸는 3장", 5, configureAdultStages),
  builtIn("reference_sheet", "레퍼런스 시트", "한 캐릭터의 정면·측면·후면", 3, configureTurnaround),
  builtIn("expression_sheet", "표정 시트", "한 캐릭터의 표정 여섯 가지", 4, configureExpressionSheet),
  builtIn("portrait", "SNS 프로필", "1024×1024 얼굴 클로즈업", 0, (recipe) => {
    recipe.settingsOverride = { width: 1024, height: 1024 };
    const composition = recipe.slots.find((slot) => slot.type === "composition");
    if (composition) composition.tags = [{ entryId: entryIdOf("camera", "close-up") }];
  }),
  builtIn("transparent", "투명 배경 입식", "투명 배경에 전신 캐릭터", 1, (recipe) => {
    recipe.settingsOverride = { transparentBackground: true };
    const scene = recipe.slots.find((slot) => slot.type === "scene");
    const composition = recipe.slots.find((slot) => slot.type === "composition");
    if (scene) scene.tags = [{ entryId: entryIdOf("scene", "transparent background") }];
    if (composition) composition.tags = [
      { entryId: entryIdOf("camera", "full body") }, { entryId: entryIdOf("pose", "standing") },
    ];
  }),
  builtIn("two_shot", "투샷", "두 캐릭터를 나란히 배치", 2, (recipe) => {
    const second = recipe.slots.find((slot) => slot.type === "character" && slot.index === 2);
    const scene = recipe.slots.find((slot) => slot.type === "scene");
    if (second) second.enabled = true;
    if (scene) scene.sentences = ["The two characters stand side by side."];
  }),
];
