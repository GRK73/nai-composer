import type { CharIndex, SceneRecipe } from "../model";
import type { Collected } from "./collect";
import type { Candidate } from "./types";

export const DEFAULT_CROSS_UC_LIMIT = 12;
export const MAX_CROSS_UC_LIMIT = 30;

function visibleTraits(candidates: Candidate[], index: CharIndex): Candidate[] {
  return candidates.filter(({ target, entry, excluded }) => entry && !excluded && target.field === "char" &&
    target.character === index && ["appearance", "body", "outfit"].includes(entry.category) && entry.subcategory !== "착용 상태");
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
  const traits = new Map(collected.characters.map(({ index }) => [index, visibleTraits(collected.candidates, index)]));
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
