// 캐릭터 템플릿·그림체 프리셋 저장소 (명세 3.7: 메타데이터는 SQLite JSON 열)
// 앱 안에서는 SQLite, 브라우저 미리보기에서는 localStorage를 쓴다 (화면 확인용).
// 저장 JSON에는 schemaVersion을 넣고, 읽을 때 migrate* 함수가 빠진 필드를 채운다.

import { validScene } from "../core/geometry/scene";
import { parseBaseCaption } from "../core/api/references";
import { DEFAULT_SETTINGS, RECIPE_SCHEMA_VERSION, type CharacterReference, type CharacterTemplate, type SceneRecipe, type SceneTemplate, type Slot, type StylePreset } from "../core/model";
import { builtInTemplates, defaultRecipe, pendingPlaceholders } from "../core/scenes";
import { inApp } from "./backend";
import { database as db } from "./db";

export const TEMPLATE_SCHEMA_VERSION = 1;

export interface Stored<T> {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  data: T;
}

type Table = "character_templates" | "style_presets" | "scene_recipes" | "scene_templates";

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
  if (table === "scene_templates") {
    const { builtIn, hidden, order } = item as unknown as SceneTemplate;
    await d.execute(
      `INSERT INTO scene_templates (id, name, data, created_at, updated_at, built_in, hidden, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at,
         built_in = excluded.built_in, hidden = excluded.hidden, sort_order = excluded.sort_order`,
      [item.id, item.name, payload, createdAt, now, Number(builtIn), Number(hidden), order],
    );
    return { id: item.id, name: item.name, createdAt, updatedAt: now, data: item };
  }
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

function savedReferences(raw: unknown): CharacterReference[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const r = obj(item);
    if (typeof r.imagePath !== "string" || !r.imagePath.trim()) return [];
    const { kind, preferSameOutfit } = parseBaseCaption(r.kind);
    const strength = typeof r.strength === "number" && Number.isFinite(r.strength) ? Math.min(5, Math.max(0, r.strength)) : 1;
    return [{
      imagePath: r.imagePath,
      kind,
      strength,
      preferSameOutfit: typeof r.preferSameOutfit === "boolean" ? r.preferSameOutfit : preferSameOutfit,
      ...(r.isSheet === true ? { isSheet: true } : {}),
    }];
  });
}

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
    references: savedReferences(r.references),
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
    styleRefs: savedReferences(r.styleRefs).map(({ imagePath, strength }) => ({ imagePath, strength })),
    settings: { ...DEFAULT_SETTINGS, ...obj(r.settings) },
    sampleImages: Array.isArray(r.sampleImages) ? r.sampleImages : [],
    ...(r.sourceModel ? { sourceModel: String(r.sourceModel) } : {}),
  };
}

export function migrateRecipe(raw: unknown): SceneRecipe {
  const r = obj(raw);
  if (!Array.isArray(r.slots)) throw new Error("저장된 레시피에 슬롯이 없습니다.");
  if (Number(r.schemaVersion ?? 1) > RECIPE_SCHEMA_VERSION) throw new Error("더 최신 버전에서 저장된 레시피입니다.");
  const base = defaultRecipe(String(r.id ?? "recipe_restored"));
  const slots = r.slots.map((value: unknown): Slot => {
    const s = obj(value);
    const fallback = base.slots.find((slot) => slot.type === s.type && (slot.type !== "character" || slot.index === s.index));
    if (!fallback) throw new Error("저장된 레시피에 지원하지 않는 슬롯이 있습니다.");
    const slot = { ...fallback, ...s } as Slot;
    if (slot.type === "outfit") {
      const overrides = { ...slot.perCharacter };
      for (const index of [1, 2] as const) {
        const outfit = overrides[index];
        if (outfit?.references) {
          overrides[index] = {
            ...outfit,
            references: savedReferences(outfit.references).map(({ imagePath, strength }) => ({ imagePath, strength })),
          };
        }
      }
      return { ...slot, perCharacter: overrides };
    }
    if (slot.type === "style" || slot.type === "character") {
      const source = obj(slot.source);
      if (typeof source.placeholder === "string") return { ...slot, source: { placeholder: source.placeholder } };
      const info = { sourceId: String(source.sourceId ?? ""), sourceUpdatedAt: String(source.sourceUpdatedAt ?? "") };
      if (slot.type === "style") return { ...slot, source: { ...info, data: migrateStyle(source.data) } };
      return { ...slot, source: { ...info, data: migrateCharacter(source.data) } };
    }
    return slot;
  });
  return { ...base, ...r, slots, scene3d: !r.sheetLayout && validScene(r.scene3d) ? r.scene3d : undefined, schemaVersion: RECIPE_SCHEMA_VERSION };
}

function migrateSceneTemplate(raw: unknown): SceneTemplate {
  const value = obj(raw);
  return { ...value, recipe: migrateRecipe(value.recipe) } as SceneTemplate;
}

export const repo = {
  listRecipes: () => list("scene_recipes", migrateRecipe),
  saveRecipe: (recipe: SceneRecipe) => {
    if (pendingPlaceholders(recipe)) throw new Error("빈 자리를 먼저 채워 주세요.");
    return save("scene_recipes", recipe);
  },
  deleteRecipe: (id: string) => remove("scene_recipes", id),
  listSceneTemplates: async () => {
    const rows = await list("scene_templates", migrateSceneTemplate);
    const defaults = builtInTemplates.map((t) => {
      const override = rows.find((row) => row.id === t.id)?.data;
      return { ...t, hidden: override?.hidden ?? t.hidden, order: override?.order ?? t.order };
    });
    return [...defaults, ...rows.filter((row) => !row.data.builtIn).map((row) => ({ ...row.data, createdAt: row.createdAt, updatedAt: row.updatedAt }))]
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  },
  saveSceneTemplate: async (template: SceneTemplate) => {
    const row = await save("scene_templates", template);
    return { ...template, createdAt: row.createdAt, updatedAt: row.updatedAt };
  },
  deleteSceneTemplate: (id: string) => {
    if (builtInTemplates.some((t) => t.id === id)) throw new Error("기본 템플릿은 숨길 수 있습니다.");
    return remove("scene_templates", id);
  },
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
