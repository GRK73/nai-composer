import type { TagLookup } from "./assemble";
import { randomSeed } from "./api/request";
import { type CharIndex, type SceneRecipe, type SelectedTag, type Slot, type TagCategory, type VariationPlan, isPlaceholder } from "./model";
import { getOutfitTagList } from "./outfit";

export const DEFAULT_VARIATION_LIMIT = 20;
export const MAX_VARIATION_LIMIT = 100;
export const MAX_SEED = 4_294_967_295;

type Axis = VariationPlan["axes"][number];
type VariationSlot = Extract<Slot, { type: "scene" | "composition" | "expression" | "outfit" }>;

export const VARIATION_CATEGORIES: Record<VariationSlot["type"], TagCategory[]> = {
  scene: ["scene"],
  composition: ["camera", "pose"],
  expression: ["expression"],
  outfit: ["outfit"],
};

export function availableVariationTargets(recipe: SceneRecipe): { slot: VariationSlot; character?: CharIndex }[] {
  const targets: { slot: VariationSlot; character?: CharIndex }[] = [];
  for (const slot of recipe.slots) {
    if (!slot.enabled || slot.locked) continue;
    if (slot.type === "scene" || (slot.type === "composition" && !recipe.sheetLayout && !recipe.scene3d)) targets.push({ slot });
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
  const targets = availableVariationTargets(recipe);
  const seen = new Set<string>();
  const axes = plan.axes.filter((axis) => {
    const key = `${axis.slotId}:${axis.character ?? ""}`;
    if (seen.has(key) || !axis.options.length || !targets.some((t) => t.slot.id === axis.slotId && t.character === axis.character)) return false;
    seen.add(key);
    return true;
  });
  const seeds = parseSeeds(plan.seeds.join(","));
  const count = axes.reduce((total, axis) => Math.min(Number.MAX_SAFE_INTEGER, total * axis.options.length), seeds.length || 1);
  return { axes, seeds, count, exceedsLimit: count > limit, skipped: plan.axes.length - axes.length };
}

function applyOption(recipe: SceneRecipe, axis: Axis, tags: SelectedTag[], lookup: TagLookup) {
  const slot = recipe.slots.find((s) => s.id === axis.slotId);
  if (slot?.type === "scene" || slot?.type === "composition") slot.tags = structuredClone(tags);
  if (!axis.character) return;
  if (slot?.type === "expression") slot.perCharacter[axis.character] = structuredClone(tags);
  if (slot?.type === "outfit") {
    const outfit = { parts: {}, wearState: [] };
    for (const tag of tags) {
      const entry = lookup(tag.entryId);
      if (entry?.category !== "outfit") throw new Error("의상 변형에 사용할 수 없는 태그입니다.");
      getOutfitTagList(outfit, entry).push(structuredClone(tag));
    }
    slot.perCharacter[axis.character] = { start: "empty", ...outfit };
  }
}

export function expandVariations(recipe: SceneRecipe, plan: VariationPlan, limit: number, lookup: TagLookup) {
  const { axes, seeds, count, exceedsLimit } = variationSummary(recipe, plan, limit);
  if (exceedsLimit) throw new Error(`변형 생성 상한 ${limit}장을 넘었습니다.`);
  if (count < 2) throw new Error("옵션 또는 시드를 추가해 조합을 2개 이상 만드세요.");
  let recipes = [structuredClone(recipe)];
  for (const axis of axes) {
    recipes = recipes.flatMap((previous) => axis.options.map((option) => {
      const next = structuredClone(previous);
      applyOption(next, axis, option, lookup);
      return next;
    }));
  }
  return recipes.flatMap((variant) => (seeds.length ? seeds : [recipe.seed ?? randomSeed()]).map((seed) => ({
    seed,
    recipe: { ...variant, seed, variation: undefined },
  })));
}
