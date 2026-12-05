import type { BodyRegion, CharIndex, SceneRecipe } from "../model";
import type { Collected } from "./collect";
import type { Candidate } from "./types";

export const DEFAULT_CROSS_UC_LIMIT = 12;
export const MAX_CROSS_UC_LIMIT = 30;

const shotRegions: Record<string, BodyRegion[]> = {
  "close-up": ["hairTop", "face", "eyes", "neck", "wholeBody"],
  portrait: ["hairTop", "face", "eyes", "neck", "chest", "wholeBody"],
  "upper body": ["hairTop", "face", "eyes", "neck", "chest", "waist", "arms", "hands", "back", "wholeBody"],
  "cowboy shot": ["hairTop", "face", "eyes", "neck", "chest", "waist", "arms", "hands", "back", "hips", "thighs", "knees", "wholeBody"],
};

function visibleTraits(candidates: Candidate[], index: CharIndex, camera: Set<string>, lookingBack: boolean): Candidate[] {
  const regions = Object.entries(shotRegions).find(([shot]) => camera.has(shot))?.[1];
  return candidates.filter((candidate) => {
    const { target, entry } = candidate;
    if (!entry || candidate.excluded || target.field !== "char" || target.character !== index ||
        !["appearance", "body", "outfit"].includes(entry.category) || entry.subcategory === "착용 상태") return false;
    if (candidate.pinned) return true;
    if (regions && entry.regions.length && !entry.regions.some((region) => regions.includes(region))) return false;
    return entry.facing !== "front" || entry.identity === "high" || !camera.has("from behind") || lookingBack;
  });
}

function priority(candidate: Candidate) {
  const entry = candidate.entry!;
  if (entry.subcategory === "머리색" || entry.subcategory === "눈 색") return { rank: 4, weight: 1.3 };
  if (entry.leakProne) return { rank: 5, weight: 1.5 };
  if (entry.category === "body") return { rank: 3 };
  if (entry.category === "appearance") return { rank: 2 };
  return { rank: 1 };
}

export function addCrossUC(recipe: SceneRecipe, collected: Collected, defaultLimit: number): void {
  if (recipe.sheetLayout || collected.characters.length < 2) return;
  const limit = Math.min(MAX_CROSS_UC_LIMIT, Math.max(0, Math.trunc(recipe.crossUc?.limit ?? defaultLimit)));
  const camera = new Set(collected.candidates.filter((c) => c.target.field === "base" && c.target.section === "camera").map((c) => c.text));
  const traits = new Map(collected.characters.map(({ index }) => {
    const lookingBack = collected.candidates.some((c) => c.target.field === "char" && c.target.character === index && c.text === "looking back");
    return [index, visibleTraits(collected.candidates, index, camera, lookingBack)];
  }));
  const normalized = (text: string) => text.trim().toLowerCase();

  for (const { index } of collected.characters) {
    const own = collected.candidates.filter((candidate) => candidate.target.field === "char" && candidate.target.character === index);
    const present = new Set(own.map((c) => normalized(c.text)));
    const ownEntries = new Set(own.map((c) => c.entry?.id));
    const excluded = new Set(recipe.crossUc?.excluded?.[index] ?? []);
    const others = collected.characters.filter((c) => c.index !== index).flatMap((c) => traits.get(c.index) ?? [])
      .sort((a, b) => priority(b).rank - priority(a).rank);
    let used = 0;
    for (const candidate of others) {
      const text = normalized(candidate.text);
      const entry = candidate.entry!;
      if (present.has(text)) continue;
      // 색만 다른 같은 의상이라면 상대의 색+아이템만 넣고 공통 아이템 이름은 뺀다.
      if (entry.colorable && ownEntries.has(entry.id) && text === normalized(entry.tag)) continue;
      present.add(text);
      const removed = excluded.has(text);
      if (!removed && used >= limit) continue;
      collected.candidates.push({
        ...candidate,
        weight: priority(candidate).weight,
        target: { field: "charUc", character: index },
        crossUcFor: index,
        excluded: removed ? "직접 제외" : undefined,
      });
      if (!removed) {
        used += 1;
        collected.log.push({ stage: "crossUC", message: `캐릭터 ${index} 자동 UC에 추가: ${candidate.text}`, origin: candidate.origin });
      }
    }
  }
}
