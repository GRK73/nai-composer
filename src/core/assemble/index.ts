// 조립 파이프라인 assemble(recipe, ...) (명세 5.8). 각 단계는 순수 함수.
// collect → derive3d → visibility → conflicts → crossUC → budget → emit.

import type { SceneRecipe } from "../model";
import { collect, type TagLookup } from "./collect";
import { addCrossUC, DEFAULT_CROSS_UC_LIMIT } from "./crossUC";
import { addGeometry, applyVisibility } from "./geometry";
import { findConflicts } from "./conflicts";
import { emit, type EmitOptions } from "./emit";
import type { AssembleResult } from "./types";

export function assemble(recipe: SceneRecipe, lookup: TagLookup, opts: EmitOptions = {}): AssembleResult {
  const collected = collect(recipe, lookup);
  const geometry = addGeometry(recipe, collected, lookup, opts.previousGeometry);
  applyVisibility(recipe, collected, geometry);
  const conflicts = findConflicts(collected.candidates);
  addCrossUC(recipe, collected, opts.crossUcLimit ?? DEFAULT_CROSS_UC_LIMIT);
  return emit(recipe, collected, conflicts, opts, geometry);
}

export type { AssembleResult } from "./types";
export { RAW_PREFIX, type TagLookup } from "./collect";
