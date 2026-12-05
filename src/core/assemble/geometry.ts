import { deriveGeometry } from "../geometry/derive";
import { viewAspect } from "../geometry/scene";
import type { GeometryResult } from "../geometry/types";
import { DEFAULT_SETTINGS, type BodyRegion, type SceneRecipe } from "../model";
import { entryIdOf } from "../tagdb";
import { describeCharacter, type Collected, type TagLookup } from "./collect";
import type { Candidate, Origin } from "./types";

const FRAME_REGIONS: Record<string, readonly BodyRegion[]> = {
  "close-up": ["hairTop", "face", "eyes", "neck", "wholeBody"],
  portrait: ["hairTop", "face", "eyes", "neck", "chest", "wholeBody"],
  "upper body": ["hairTop", "face", "eyes", "neck", "chest", "arms", "hands", "waist", "back", "wholeBody"],
  "cowboy shot": ["hairTop", "face", "eyes", "neck", "chest", "arms", "hands", "waist", "hips", "thighs", "knees", "back", "wholeBody"],
};

export function addGeometry(
  recipe: SceneRecipe, collected: Collected, lookup: TagLookup, previous?: GeometryResult["camera"],
): GeometryResult | undefined {
  const settings = { ...DEFAULT_SETTINGS, ...collected.style?.settings, ...recipe.settingsOverride };
  const characters = collected.characters.map((char) => ({ ...char, description: describeCharacter(char.template, lookup) }));
  const geometry = deriveGeometry(recipe, characters, viewAspect(settings), previous);
  if (!geometry) return undefined;
  const slot = recipe.slots.find((row) => row.type === "composition" && row.enabled);
  if (slot?.type !== "composition") return undefined;
  const origin: Origin = { slotId: slot.id, slotType: "composition" };
  for (const value of geometry.terms) {
    if (!value.text) continue;
    const id = value.text;
    const from = { ...origin, character: value.character };
    const tag = value.character ? lookup(entryIdOf("pose", id)) ?? lookup(entryIdOf("expression", id)) : lookup(entryIdOf("camera", id));
    const target: Candidate["target"] = value.character
      ? { field: "char", section: value.axis.startsWith("gaze-") ? "expression" : "pose", character: value.character }
      : { field: "base", section: "camera" };
    collected.candidates.push({
      text: id, kind: value.sentence ? "sentence" : "tag", origin: from, target, entry: tag, weight: value.weight,
      pinned: slot.geometry?.pins?.some((pin) => pin.id === value.id),
    });
    collected.log.push({ stage: "derive3d", message: `3D 판정으로 추가: ${id}`, origin: from });
  }
  for (const char of collected.characters) {
    if (!geometry.actors[char.index]?.onScreen) collected.warnings.push({
      kind: "info",
      message: `캐릭터 ${char.index}번이 출력 프레임 밖에 있습니다.`,
      origins: [origin],
    });
  }
  return geometry;
}

export function applyVisibility(recipe: SceneRecipe, collected: Collected, geometry?: GeometryResult): void {
  if (recipe.sheetLayout) return;
  const camera = collected.candidates.filter((value) => value.target.field === "base" && value.target.section === "camera").map((value) => value.text);
  const fallbackFrame = FRAME_REGIONS[camera.find((tag) => !!FRAME_REGIONS[tag]) ?? ""];
  for (const item of collected.candidates) {
    const { target, entry } = item;
    if (target.field !== "char" || !entry || item.pinned || item.excluded || !["appearance", "body", "outfit"].includes(entry.category)) continue;
    const actor = geometry?.actors[target.character];
    const regions = actor?.visible ?? fallbackFrame;
    const rear = actor?.rear ?? camera.includes("from behind");
    const index = target.character;
    const lookingBack = actor?.lookingBack ?? collected.candidates.some((candidate) =>
      candidate.target.field === "char" && candidate.target.character === index && candidate.text === "looking back");
    if (regions && entry.regions.length > 0 && !entry.regions.some((region) => regions.includes(region))) item.excluded = "프레임 밖";
    else if (rear && !lookingBack && entry.facing === "front" && entry.identity !== "high") item.excluded = "뒷모습에서 가려짐";
    if (item.excluded) collected.log.push({ stage: "visibility", message: `${item.excluded}: ${item.text}`, origin: item.origin });
  }
}
