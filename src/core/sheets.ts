import type { CharacterTemplate, SceneRecipe, SheetLayout } from "./model";

export const SHEET_CANDIDATE_COUNT = 4;
export const MAX_SHEET_BOXES = 32;

export function turnaroundLayout(character: 1 | 2 = 1): SheetLayout {
  return {
    character,
    boxes: [
      { x: 0.18, y: 0.5, addTags: [] },
      { x: 0.5, y: 0.5, addTags: ["from side"] },
      { x: 0.82, y: 0.5, addTags: ["from behind"] },
    ],
  };
}

export function configureTurnaround(recipe: SceneRecipe) {
  recipe.sheetLayout = turnaroundLayout();
  recipe.suppressReferences = true;
  recipe.settingsOverride = { ...recipe.settingsOverride, width: 1216, height: 832 };
  const scene = recipe.slots.find((slot) => slot.type === "scene");
  if (scene?.type === "scene") {
    scene.tags = ["reference sheet", "multiple views", "turnaround", "full body", "standing", "simple background", "white background", "no text"]
      .map((tag) => ({ entryId: `raw:${tag}` }));
    scene.sentences = ["All three figures are the same person."];
  }
}

export function expressionLayout(): SheetLayout {
  const tags = ["smile", "laughing", "surprised", "angry", "sad", "expressionless"];
  return {
    character: 1,
    boxes: tags.map((tag, i) => ({ x: [0.18, 0.5, 0.82][i % 3], y: i < 3 ? 0.27 : 0.73, addTags: ["portrait", tag] })),
  };
}

export function configureExpressionSheet(recipe: SceneRecipe) {
  recipe.sheetLayout = expressionLayout();
  recipe.settingsOverride = { ...recipe.settingsOverride, width: 1216, height: 832 };
  const scene = recipe.slots.find((slot) => slot.type === "scene");
  if (scene?.type === "scene") {
    scene.tags = ["expression sheet", "multiple views", "expressions", "simple background", "no text"].map((tag) => ({ entryId: `raw:${tag}` }));
    scene.sentences = ["All six portraits show the same person."];
  }
}


function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => JSON.stringify(key) + ":" + stable(item)).join(",") + "}";
  }
  return JSON.stringify(value);
}

/** 시트에 영향을 주는 입력만 해시한다. 3D 미세 조정값 및 메모·레퍼런스 자체는 제외. */
export function referenceSyncHash(character: CharacterTemplate): string {
  const { model, appearance, appearanceSentences, colors, body, baseOutfit } = character;
  const value = stable({
    model, appearance, appearanceSentences, colors,
    body: { sliders: body.sliders, tags: body.tags, height: body.height.step },
    baseOutfit: { parts: baseOutfit.parts, wearState: baseOutfit.wearState },
  });
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(value)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, "0");
}
