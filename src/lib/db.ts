import Database from "@tauri-apps/plugin-sql";
import type { AssembledRequest } from "../core/assemble/types";
import type { SceneRecipe } from "../core/model";
import { inApp } from "./backend";

let dbPromise: Promise<Database> | null = null;

export function database(): Promise<Database> {
  return (dbPromise ??= Database.load("sqlite:composer.db").catch((error) => {
    dbPromise = null;
    throw error;
  }));
}

export interface HistoryRow {
  id: string;
  job_id: string;
  image_path: string;
  format: string;
  seed: number;
  created_at: string;
  recipe_name: string;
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
  await (await database()).execute(
    `INSERT INTO history (id, job_id, image_path, format, seed, parent_id, recipe_snapshot, assembled, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT(id) DO NOTHING`,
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

export async function recentHistory(limit = 50, query = "", offset = 0): Promise<HistoryRow[]> {
  if (!inApp) return [];
  return (await database()).select<HistoryRow[]>(
    `SELECT id, job_id, image_path, format, seed, created_at,
       CASE WHEN json_valid(recipe_snapshot) THEN coalesce(json_extract(recipe_snapshot, '$.name'), '') ELSE '' END AS recipe_name
     FROM history
     WHERE instr(lower(recipe_name || ' ' || seed), lower($1)) > 0 OR $1 = ''
     ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [query, limit, offset],
  );
}

export async function readHistorySnapshot(id: string): Promise<{ recipe: unknown; seed: number }> {
  const [row] = await (await database()).select<{ recipe_snapshot: string; seed: number }[]>(
    "SELECT recipe_snapshot, seed FROM history WHERE id = $1", [id],
  );
  if (!row) throw new Error("생성 기록을 찾을 수 없습니다.");
  return { recipe: JSON.parse(row.recipe_snapshot), seed: row.seed };
}

export async function readSetting(key: string): Promise<string | null> {
  if (!inApp) return localStorage.getItem(`nai-composer:setting:${key}`);
  const [row] = await (await database()).select<{ value: string }[]>("SELECT value FROM settings WHERE key = $1", [key]);
  return row?.value ?? null;
}

export async function writeSetting(key: string, value: string): Promise<void> {
  if (!inApp) {
    localStorage.setItem(`nai-composer:setting:${key}`, value);
    return;
  }
  await (await database()).execute(
    "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}
