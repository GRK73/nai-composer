import { MAX_REFERENCES } from "../api/references";
import { hasClothingOverride } from "../outfit";
import type { CharIndex, SceneRecipe, Slot } from "../model";
import type { Collected } from "./collect";
import type { AssembledReference, LogEntry, Warning } from "./types";

export function preciseReferences(
  recipe: SceneRecipe, collected: Collected, visible: Collected["characters"], warnings: Warning[], log: LogEntry[],
): AssembledReference[] {
  if (recipe.suppressReferences) return [];
  const references: AssembledReference[] = [];
  const hasCharacterImages = new Set<CharIndex>();
  const outfit = recipe.slots.find((slot): slot is Extract<Slot, { type: "outfit" }> => slot.type === "outfit" && slot.enabled);
  for (const char of visible) {
    const slot = recipe.slots.find((slot) => slot.type === "character" && slot.id === char.slotId);
    const override = outfit?.perCharacter[char.index];
    const newClothes = (override?.references ?? []).filter((ref) => ref.imagePath);
    const replaceClothing = hasClothingOverride(override) || newClothes.length > 0;
    const characterReferences = slot?.type === "character" && slot.useReferences !== false ? char.template.references : [];
    for (const ref of characterReferences) {
      if (!ref.imagePath) continue;
      const origin = { slotId: char.slotId, slotType: "character" as const, character: char.index };
      const characterKind = ref.kind === "character" || ref.kind === "character&style";
      if (characterKind) hasCharacterImages.add(char.index);
      if (replaceClothing && ref.kind === "costume") {
        log.push({ stage: "emit", message: "장면 의상이 지정되어 템플릿 의상 레퍼런스를 제외했습니다", origin });
        continue;
      }
      if (replaceClothing && characterKind) log.push({
        stage: "emit", message: "장면 의상 덮어쓰기로 캐릭터 레퍼런스의 같은 의상 선호를 껐습니다", origin,
      });
      references.push({ ...ref, preferSameOutfit: replaceClothing && characterKind ? false : ref.preferSameOutfit, origin });
    }
    if (outfit) {
      const origin = { slotId: outfit.id, slotType: "outfit" as const, character: char.index };
      for (const ref of newClothes) references.push({ ...ref, kind: "costume", origin });
    }
  }
  if (collected.styleSlotId) {
    const origin = { slotId: collected.styleSlotId, slotType: "style" as const };
    for (const ref of collected.style?.styleRefs ?? []) {
      if (ref.imagePath) references.push({ ...ref, kind: "style", origin });
    }
  }
  if (hasCharacterImages.size > 1) warnings.push({
    kind: "reference",
    message: "서로 다른 캐릭터의 레퍼런스가 한 이미지에서 섞일 수 있습니다. 캐릭터 슬롯에서 레퍼런스를 개별적으로 끌 수 있습니다.",
    origins: references.flatMap((ref) => ref.origin?.character ? [ref.origin] : []),
  });
  if (references.length > MAX_REFERENCES) warnings.push({
    kind: "reference",
    message: `레퍼런스 ${references.length}장은 요청 상한 ${MAX_REFERENCES}장을 넘습니다.`,
    origins: [],
  });
  return references;
}
