// 조립 파이프라인 assemble(recipe, ...) (명세 5.8). 각 단계는 순수 함수.
// 1 collect · 4 conflicts · 5 crossUC · 6 budget · 7 emit.
// 3D에서 계산하는 구도·가림은 M5에서 연결한다.

import type { SceneRecipe } from "../model";
import { collect, type TagLookup } from "./collect";
import { addCrossUC, DEFAULT_CROSS_UC_LIMIT } from "./crossUC";
import { findConflicts } from "./conflicts";
import { emit, type EmitOptions } from "./emit";
import type { AssembleResult } from "./types";

export function assemble(recipe: SceneRecipe, lookup: TagLookup, opts: EmitOptions = {}): AssembleResult {
  const collected = collect(recipe, lookup);
  const conflicts = findConflicts(collected.candidates);
  addCrossUC(recipe, collected, opts.crossUcLimit ?? DEFAULT_CROSS_UC_LIMIT);
  return emit(recipe, collected, conflicts, opts);
}

export type { AssembleResult } from "./types";
export { RAW_PREFIX, type TagLookup } from "./collect";
