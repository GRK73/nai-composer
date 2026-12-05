import type { TagLookup } from "./assemble";
import { randomSeed } from "./api/request";
import { type CharIndex, type OutfitSet, type SceneRecipe, type SelectedTag, type Slot, type TagCategory, type VariationPlan, isPlaceholder } from "./model";
import { getOutfitTagList } from "./outfit";

export const DEFAULT_VARIATION_LIMIT = 20;
export const MAX_VARIATION_LIMIT = 100;
export const MAX_SEED = 4_294_967_295;

type Axis = VariationPlan["axes"][number];
type VariationSlot = Extract<Slot, { type: "scene" | "composition" | "expression" | "outfit" }>;

export const VARIATION_CATEGORIES: Record<VariationSlot["type"], TagCategory[]> = {
  scene: ["scene"],
  composition: ["camera", "pose", "action"],
  expression: ["expression"],
  outfit: ["outfit"],
};

export function availableVariationTargets(recipe: SceneRecipe, configured: Axis[] = []): { slot: VariationSlot; character?: CharIndex }[] {
  const targets: { slot: VariationSlot; character?: CharIndex }[] = [];
  for (const slot of recipe.slots) {
    if (!slot.enabled || slot.locked) continue;
    if (slot.type === "scene" || (slot.type === "composition" && !recipe.sheetLayout &&
      (!recipe.scene3d || configured.some((axis) => axis.group === "stage" && axis.slotId === slot.id)))) targets.push({ slot });
    if (slot.type === "outfit" || slot.type === "expression") {
      for (const c of recipe.slots) {
        if (c.type !== "character" || !c.enabled || isPlaceholder(c.source)) continue;
        if (!recipe.sheetLayout || recipe.sheetLayout.character === c.index) targets.push({ slot, character: c.index });
      }
    }
  }
  return targets;
}

export function parseSeeds(text: string): number[] {
  const values = text.trim() ? text.trim().split(/[\s,]+/).map(Number) : [];
  if (values.some((seed) => !Number.isInteger(seed) || seed < 1 || seed > MAX_SEED)) {
    throw new Error(`시드는 1~${MAX_SEED.toLocaleString()}의 정수여야 합니다.`);
  }
  if (new Set(values).size !== values.length) throw new Error("같은 시드가 두 번 들어 있습니다.");
  return values;
}

export function variationSummary(recipe: SceneRecipe, plan: VariationPlan, limit: number) {
  const targets = availableVariationTargets(recipe, plan.axes);
  const seen = new Set<string>();
  const axes = plan.axes.filter((axis) => {
    const key = `${axis.slotId}:${axis.character ?? ""}`;
    if (seen.has(key) || !axis.options.length || !targets.some((t) => t.slot.id === axis.slotId && t.character === axis.character)) return false;
    seen.add(key);
    return true;
  });
  const dimensions: Axis[][] = [];
  let stages: Axis[] | undefined;
  for (const axis of axes) {
    if (axis.group === "stage") {
      if (!stages) { stages = []; dimensions.push(stages); }
      stages.push(axis);
    } else dimensions.push([axis]);
  }
  const groupMismatch = !!stages?.some((axis) => axis.options.length !== stages[0].options.length);
  const seeds = parseSeeds(plan.seeds.join(","));
  const count = dimensions.reduce((total, dimension) => Math.min(Number.MAX_SAFE_INTEGER, total * dimension[0].options.length), seeds.length || 1);
  const duplicate = !groupMismatch && dimensions.some((dimension) => {
    const signatures = dimension[0].options.map((_, index) =>
      JSON.stringify(dimension.map((axis) => axis.options[index].map((tag) => JSON.stringify(tag)).sort())));
    return new Set(signatures).size !== signatures.length;
  });
  return { axes, dimensions, seeds, count, groupMismatch, duplicate, exceedsLimit: count > limit, skipped: plan.axes.length - axes.length };
}

function applyOption(recipe: SceneRecipe, axis: Axis, tags: SelectedTag[], lookup: TagLookup) {
  const slot = recipe.slots.find((s) => s.id === axis.slotId);
  if (slot?.type === "scene") slot.tags = structuredClone(tags);
  if (slot?.type === "composition") {
    const fixed = axis.group === "stage" ? slot.tags.filter((tag) => lookup(tag.entryId)?.category !== "action") : [];
    slot.tags = [...fixed, ...structuredClone(tags)];
  }
  if (!axis.character) return;
  if (slot?.type === "expression") slot.perCharacter[axis.character] = structuredClone(tags);
  if (slot?.type === "outfit" && tags.length) {
    const outfit: Pick<OutfitSet, "parts" | "wearState"> = { parts: {}, wearState: [] };
    for (const tag of tags) {
      const entry = lookup(tag.entryId);
      if (entry?.category !== "outfit") throw new Error("의상 변형에 사용할 수 없는 태그입니다.");
      getOutfitTagList(outfit, entry).push(structuredClone(tag));
    }
    const current = slot.perCharacter[axis.character];
    slot.perCharacter[axis.character] = {
      ...current,
      start: current?.start ?? "template",
      parts: { ...current?.parts, ...outfit.parts },
      ...(outfit.wearState.length ? { wearState: outfit.wearState } : {}),
    };
  }
}

export function expandVariations(recipe: SceneRecipe, plan: VariationPlan, limit: number, lookup: TagLookup) {
  const { dimensions, seeds, count, exceedsLimit, groupMismatch, duplicate } = variationSummary(recipe, plan, limit);
  if (groupMismatch) throw new Error("연결된 장면 단계의 옵션 개수가 다릅니다.");
  if (duplicate) throw new Error("같은 축 또는 단계의 조합은 서로 달라야 합니다.");
  if (exceedsLimit) throw new Error(`변형 생성 상한 ${limit}장을 넘었습니다.`);
  if (count < 2) throw new Error("옵션 또는 시드를 추가해 조합을 2개 이상 만드세요.");
  let recipes = [structuredClone(recipe)];
  for (const dimension of dimensions) {
    recipes = recipes.flatMap((previous) => dimension[0].options.map((_, index) => {
      const next = structuredClone(previous);
      for (const axis of dimension) applyOption(next, axis, axis.options[index], lookup);
      return next;
    }));
  }
  const batchSeeds = seeds.length ? seeds : [recipe.seed ?? randomSeed()];
  return recipes.flatMap((variant) => batchSeeds.map((seed) => ({
    seed,
    recipe: { ...variant, seed, variation: undefined },
  })));
}
