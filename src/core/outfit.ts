import type { CharacterTemplate, OutfitOverride, OutfitPart, OutfitSet, SelectedTag, TagEntry } from "./model";

export const OUTFIT_PART_OF: Record<string, OutfitPart | "wear"> = {
  "원피스·세트": "top",
  상의: "top",
  "칼라·리본": "collar",
  하의: "bottom",
  다리: "legwear",
  신발: "shoes",
  허리: "waist",
  아우터: "outer",
  "모자·헤어 액세서리": "headwear",
  장신구: "jewelry",
  "속옷·수영복": "other",
  "착용 상태": "wear",
};

export function resolveOutfit(character: CharacterTemplate, override?: OutfitOverride) {
  const set = override?.start === "set" ? character.outfitSets.find((s) => s.name === override.setName) : undefined;
  const base = override?.start === "empty" ? { parts: {}, wearState: [] } : set ?? character.baseOutfit;
  return {
    parts: { ...base.parts, ...override?.parts },
    wearState: override?.wearState ?? base.wearState,
    missingSet: override?.start === "set" && !set,
  };
}

export function hasClothingOverride(override?: OutfitOverride): boolean {
  return !!override && (override.start !== "template" || !!Object.keys(override.parts ?? {}).length || override.wearState !== undefined);
}

export function getOutfitTagList(outfit: Pick<OutfitSet, "parts" | "wearState">, entry: TagEntry): SelectedTag[] {
  const part = OUTFIT_PART_OF[entry.subcategory] ?? "other";
  return part === "wear" ? outfit.wearState : (outfit.parts[part] ??= []);
}
