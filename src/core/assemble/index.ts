// 조립 파이프라인 assemble(recipe, ...) (명세 5.8). 각 단계는 순수 함수.
// 1 collect · 4 conflicts · 6 budget · 7 emit.
// 2 derive3d(M5) · 3 visibility(M5) · 5 crossUC(M4)는 이후 연결한다.

import type { SceneRecipe } from "../model";
import { collect, type TagLookup } from "./collect";
import { findConflicts } from "./conflicts";
import { emit, type EmitOptions } from "./emit";
import type { AssembleResult } from "./types";

export function assemble(recipe: SceneRecipe, lookup: TagLookup, opts: EmitOptions = {}): AssembleResult {
  const collected = collect(recipe, lookup);
  const conflicts = findConflicts(collected.candidates);
  return emit(recipe, collected, conflicts, opts);
}

export type { AssembleResult } from "./types";
export { RAW_PREFIX, type TagLookup } from "./collect";
