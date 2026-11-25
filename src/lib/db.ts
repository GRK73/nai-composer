// SQLite 접근 (tauri-plugin-sql). 마이그레이션은 Rust(src-tauri/src/db.rs)가 적용한다.

import Database from "@tauri-apps/plugin-sql";
import type { AssembledRequest } from "../core/assemble/types";
import type { SceneRecipe } from "../core/model";
import { inApp } from "./backend";

const DB_URL = "sqlite:composer.db";
let dbPromise: Promise<Database> | null = null;

function db(): Promise<Database> {
  if (!dbPromise) dbPromise = Database.load(DB_URL);
  return dbPromise;
}

export interface HistoryRow {
  id: string;
  job_id: string;
  image_path: string;
  format: string;
  seed: number;
  created_at: string;
}

export async function addHistory(item: {
  id: string;
  jobId: string;
  imagePath: string;
  format: string;
  seed: number;
  recipe: SceneRecipe;
  assembled: AssembledRequest;
  parentId?: string;
}): Promise<void> {
  if (!inApp) return;
  const d = await db();
  await d.execute(
    "INSERT INTO history (id, job_id, image_path, format, seed, parent_id, recipe_snapshot, assembled, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    [
      item.id,
      item.jobId,
      item.imagePath,
      item.format,
      item.seed,
      item.parentId ?? null,
      JSON.stringify(item.recipe),
      JSON.stringify(item.assembled),
      new Date().toISOString(),
    ],
  );
}

export async function recentHistory(limit = 30): Promise<HistoryRow[]> {
  if (!inApp) return [];
  const d = await db();
  return d.select<HistoryRow[]>("SELECT id, job_id, image_path, format, seed, created_at FROM history ORDER BY created_at DESC LIMIT $1", [limit]);
}
