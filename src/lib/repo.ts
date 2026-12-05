// 캐릭터 템플릿·그림체 프리셋 저장소 (명세 3.7: 메타데이터는 SQLite JSON 열)
// 앱 안에서는 SQLite, 브라우저 미리보기에서는 localStorage를 쓴다 (화면 확인용).
// 저장 JSON에는 schemaVersion을 넣고, 읽을 때 migrate* 함수가 빠진 필드를 채운다.

import Database from "@tauri-apps/plugin-sql";
import { DEFAULT_SETTINGS, type CharacterTemplate, type StylePreset } from "../core/model";
import { inApp } from "./backend";

export const TEMPLATE_SCHEMA_VERSION = 1;

export interface Stored<T> {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  data: T;
}

type Table = "character_templates" | "style_presets";

let dbPromise: Promise<Database> | null = null;
const db = () => (dbPromise ??= Database.load("sqlite:composer.db"));

function lsKey(table: Table) {
  return `nai-composer:${table}`;
}
function lsRead<T>(table: Table): Stored<T>[] {
  try {
    return JSON.parse(localStorage.getItem(lsKey(table)) ?? "[]");
  } catch {
    return [];
  }
}
function lsWrite<T>(table: Table, rows: Stored<T>[]) {
  localStorage.setItem(lsKey(table), JSON.stringify(rows));
}

async function list<T>(table: Table, migrate: (raw: unknown) => T): Promise<Stored<T>[]> {
  if (!inApp) return lsRead<unknown>(table).map((r) => ({ ...r, data: migrate(r.data) }));
  const rows = await (await db()).select<{ id: string; name: string; data: string; created_at: string; updated_at: string }[]>(
    `SELECT id, name, data, created_at, updated_at FROM ${table} ORDER BY updated_at DESC`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at, data: migrate(JSON.parse(r.data)) }));
}

async function save<T extends { id: string; name: string }>(table: Table, item: T): Promise<Stored<T>> {
  const now = new Date().toISOString();
  const payload = JSON.stringify({ schemaVersion: TEMPLATE_SCHEMA_VERSION, ...item });
  if (!inApp) {
    const rows = lsRead<T>(table);
    const old = rows.find((r) => r.id === item.id);
    const row: Stored<T> = { id: item.id, name: item.name, createdAt: old?.createdAt ?? now, updatedAt: now, data: item };
    lsWrite(table, [row, ...rows.filter((r) => r.id !== item.id)]);
    return row;
  }
  const d = await db();
  const existing = await d.select<{ created_at: string }[]>(`SELECT created_at FROM ${table} WHERE id = $1`, [item.id]);
  const createdAt = existing[0]?.created_at ?? now;
  await d.execute(
    `INSERT INTO ${table} (id, name, data, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at`,
    [item.id, item.name, payload, createdAt, now],
  );
  return { id: item.id, name: item.name, createdAt, updatedAt: now, data: item };
}

async function remove(table: Table, id: string): Promise<void> {
  if (!inApp) {
    lsWrite(table, lsRead(table).filter((r) => r.id !== id));
    return;
  }
  await (await db()).execute(`DELETE FROM ${table} WHERE id = $1`, [id]);
}

// ── 마이그레이션 (빠진 필드 채우기) ─────────────────────────────

const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" ? (v as Record<string, any>) : {});

export function migrateCharacter(raw: unknown): CharacterTemplate {
  const r = obj(raw);
  const body = obj(r.body);
  const outfit = obj(r.baseOutfit);
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? "이름 없음"),
    model: r.model === "male" ? "male" : "female",
    palette: Array.isArray(r.palette) ? r.palette : [],
    appearance: Array.isArray(r.appearance) ? r.appearance : [],
    appearanceSentences: Array.isArray(r.appearanceSentences) ? r.appearanceSentences : [],
    ...(r.colors ? { colors: { ...obj(r.colors), sentences: Array.isArray(r.colors.sentences) ? r.colors.sentences : [] } } : {}),
    body: {
      preset: String(body.preset ?? ""),
      sliders: obj(body.sliders),
      tags: Array.isArray(body.tags) ? body.tags : [],
      height: { step: ["short", "normal", "tall"].includes(body.height?.step) ? body.height.step : "normal", fine: Number(body.height?.fine ?? 0) },
    },
    baseOutfit: { name: String(outfit.name ?? "기본"), parts: obj(outfit.parts), wearState: Array.isArray(outfit.wearState) ? outfit.wearState : [] },
    outfitSets: Array.isArray(r.outfitSets) ? r.outfitSets : [],
    characterUC: Array.isArray(r.characterUC) ? r.characterUC : [],
    references: Array.isArray(r.references) ? r.references : [],
    notes: obj(r.notes),
    refSyncHash: String(r.refSyncHash ?? ""),
  };
}

export function migrateStyle(raw: unknown): StylePreset {
  const r = obj(raw);
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? "이름 없음"),
    tags: Array.isArray(r.tags) ? r.tags : [],
    rawStyle: String(r.rawStyle ?? ""),
    uc: String(r.uc ?? ""),
    styleRefs: Array.isArray(r.styleRefs) ? r.styleRefs : [],
    settings: { ...DEFAULT_SETTINGS, ...obj(r.settings) },
    sampleImages: Array.isArray(r.sampleImages) ? r.sampleImages : [],
    ...(r.sourceModel ? { sourceModel: String(r.sourceModel) } : {}),
  };
}

export const repo = {
  listCharacters: () => list("character_templates", migrateCharacter),
  saveCharacter: (t: CharacterTemplate) => save("character_templates", t),
  deleteCharacter: (id: string) => remove("character_templates", id),
  listStyles: () => list("style_presets", migrateStyle),
  saveStyle: (p: StylePreset) => save("style_presets", p),
  deleteStyle: (id: string) => remove("style_presets", id),
};

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
