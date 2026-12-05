// 스튜디오 상태 (Zustand + immer). 레시피 편집·조립 결과·생성 작업.

import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { assemble } from "../core/assemble";
import type { AssembleResult, AssembledRequest } from "../core/assemble/types";
import { buildGenerateBody, randomSeed } from "../core/api/request";
import {
  DEFAULT_SETTINGS,
  RECIPE_SCHEMA_VERSION,
  isPlaceholder,
  type CharIndex,
  type CharacterTemplate,
  type OutfitPart,
  type SceneRecipe,
  type SelectedTag,
  type Slot,
  type StylePreset,
  type TagEntry,
  type TextBubble,
} from "../core/model";
import { tagDb } from "../data/loadTagDb";
import { backend, newJobId, type JobEvent, type QueueSnapshot, type Account } from "../lib/backend";
import { addHistory } from "../lib/db";
import type { Stored } from "../lib/repo";

export const OUTFIT_PART_OF: Record<string, OutfitPart | "wear"> = {
  "원피스·세트": "top",
  상의: "top",
  "칼라·리본": "collar",
  하의: "bottom",
  다리: "legwear",
  신발: "shoes",
  허리: "waist",
  아우터: "outer",
  "모자·헤어 액세서리": "headwear",
  장신구: "jewelry",
  "속옷·수영복": "other",
  "착용 상태": "wear",
};

function blankCharacter(index: CharIndex): CharacterTemplate {
  return {
    id: `tmp_char_${index}`,
    name: `캐릭터 ${index}`,
    model: "female",
    palette: [],
    appearance: [],
    appearanceSentences: [],
    body: { preset: "", sliders: {}, tags: [], height: { step: "normal", fine: 0 } },
    baseOutfit: { name: "기본", parts: {}, wearState: [] },
    outfitSets: [],
    characterUC: [],
    references: [],
    notes: {},
    refSyncHash: "",
  };
}

function blankStyle(): StylePreset {
  return { id: "tmp_style", name: "기본 그림체", tags: [], rawStyle: "", uc: "", styleRefs: [], settings: { ...DEFAULT_SETTINGS }, sampleImages: [] };
}

const snap = <T,>(id: string, data: T) => ({ sourceId: id, sourceUpdatedAt: new Date().toISOString(), data });

export function defaultRecipe(): SceneRecipe {
  const base = { enabled: true, locked: false };
  return {
    schemaVersion: RECIPE_SCHEMA_VERSION,
    id: "recipe_draft",
    name: "새 장면",
    slots: [
      { id: "slot_style", type: "style", ...base, source: snap("tmp_style", blankStyle()) },
      { id: "slot_c1", type: "character", index: 1, ...base, source: snap("tmp_char_1", blankCharacter(1)) },
      { id: "slot_c2", type: "character", index: 2, ...base, enabled: false, source: snap("tmp_char_2", blankCharacter(2)) },
      { id: "slot_scene", type: "scene", ...base, tags: [], sentences: [] },
      { id: "slot_comp", type: "composition", ...base, pins: [], removed: [], picks: {}, tags: [] },
      { id: "slot_outfit", type: "outfit", ...base, perCharacter: {} },
      { id: "slot_expr", type: "expression", ...base, perCharacter: {} },
      { id: "slot_text", type: "text", ...base, bubbles: [] },
    ],
  };
}

export interface JobView {
  id: string;
  status: JobEvent["status"];
  label?: string;
  waitSecs?: number;
  waitStarted?: number;
  path?: string;
  error?: string;
  seed: number;
}

interface Pending {
  recipe: SceneRecipe;
  assembled: AssembledRequest;
  seed: number;
}

/** 슬롯 안에서 이 항목이 들어갈 목록 (없으면 만든다) */
function targetList(slot: Slot, entry: TagEntry, char: CharIndex): SelectedTag[] | undefined {
  switch (slot.type) {
    case "character": {
      if (isPlaceholder(slot.source)) return undefined;
      const c = slot.source.data;
      if (entry.category === "appearance") return c.appearance;
      if (entry.category === "body") return c.body.tags;
      if (entry.category === "outfit") {
        const part = OUTFIT_PART_OF[entry.subcategory] ?? "other";
        if (part === "wear") return c.baseOutfit.wearState;
        return (c.baseOutfit.parts[part] ??= []);
      }
      return undefined;
    }
    case "scene":
    case "composition":
      return slot.tags;
    case "expression":
      return (slot.perCharacter[char] ??= []);
    default:
      return undefined;
  }
}

interface StudioState {
  recipe: SceneRecipe;
  selectedSlotId: string;
  /** 표정 슬롯 등에서 편집 중인 캐릭터 */
  activeChar: CharIndex;
  result: AssembleResult;
  hasToken: boolean;
  account: Account | null;
  accountLoading: boolean;
  accountError: string | null;
  queue: QueueSnapshot | null;
  jobs: JobView[];
  pending: Record<string, Pending>;
  lastError: string | null;

  selectSlot: (id: string) => void;
  setActiveChar: (c: CharIndex) => void;
  toggleSlotEnabled: (id: string) => void;
  toggleSlotLocked: (id: string) => void;
  toggleTag: (entry: TagEntry) => void;
  isSelected: (entry: TagEntry) => boolean;
  selectedTagsOf: (slotId: string, char?: CharIndex) => SelectedTag[];
  updateSelected: (slotId: string, entryId: string, patch: Partial<SelectedTag>, char?: CharIndex) => void;
  removeSelected: (slotId: string, entryId: string, char?: CharIndex) => void;
  updateStyle: (patch: Partial<StylePreset>) => void;
  updateSettings: (patch: Partial<StylePreset["settings"]>) => void;
  updateCharacter: (index: CharIndex, patch: Partial<Pick<CharacterTemplate, "name" | "model">> & { heightStep?: "short" | "normal" | "tall"; characterUC?: string[] }) => void;
  setSceneSentences: (text: string) => void;
  setBubbles: (b: TextBubble[]) => void;
  moveSlot: (id: string, dir: -1 | 1) => void;
  resetRecipe: () => void;
  /** 저장된 템플릿을 복사해서 캐릭터 슬롯에 넣는다 (참조가 아니라 복사본) */
  setCharacterFromTemplate: (index: CharIndex, stored: Stored<CharacterTemplate>) => void;
  setStyleFromPreset: (stored: Stored<StylePreset>) => void;
  /** 원본 템플릿·프리셋이 바뀌었을 때 슬롯의 복사본을 최신으로 바꾼다 */
  refreshFromSource: (slotId: string, stored: Stored<CharacterTemplate> | Stored<StylePreset>) => void;

  refreshToken: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  generateOne: () => Promise<void>;
  onJobEvent: (e: JobEvent) => void;
  setQueue: (q: QueueSnapshot) => void;
}

function reassemble(recipe: SceneRecipe): AssembleResult {
  return assemble(recipe, tagDb.lookup);
}

export const useStudio = create<StudioState>()(
  immer((set, get) => {
    const mutate = (fn: (s: StudioState) => void) =>
      set((s) => {
        fn(s as StudioState);
        (s as StudioState).result = reassemble((s as StudioState).recipe);
      });
    const initial = defaultRecipe();
    return {
      recipe: initial,
      selectedSlotId: "slot_c1",
      activeChar: 1,
      result: reassemble(initial),
      hasToken: false,
      account: null,
      accountLoading: false,
      accountError: null,
      queue: null,
      jobs: [],
      pending: {},
      lastError: null,

      selectSlot: (id) =>
        set((s) => {
          s.selectedSlotId = id;
          const slot = s.recipe.slots.find((x) => x.id === id);
          if (slot?.type === "character") s.activeChar = slot.index;
        }),
      setActiveChar: (c) => set((s) => void (s.activeChar = c)),
      toggleSlotEnabled: (id) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === id);
          if (slot) slot.enabled = !slot.enabled;
        }),
      toggleSlotLocked: (id) =>
        set((s) => {
          const slot = s.recipe.slots.find((x) => x.id === id);
          if (slot) slot.locked = !slot.locked;
        }),

      toggleTag: (entry) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === s.selectedSlotId);
          if (!slot) return;
          const list = targetList(slot as Slot, entry, s.activeChar);
          if (!list) return;
          const at = list.findIndex((x) => x.entryId === entry.id);
          if (at >= 0) {
            list.splice(at, 1);
            return;
          }
          // 하나만 고르는 하위 분류는 화면에서 라디오처럼 (명세 5.1.1). 조립 엔진은 경고만 한다
          if (entry.exclusive) {
            for (let i = list.length - 1; i >= 0; i--) {
              const other = tagDb.lookup(list[i].entryId);
              if (other && other.category === entry.category && other.subcategory === entry.subcategory) list.splice(i, 1);
            }
          }
          list.push({ entryId: entry.id });
        }),
      isSelected: (entry) => {
        const s = get();
        const slot = s.recipe.slots.find((x) => x.id === s.selectedSlotId);
        if (!slot) return false;
        // targetList가 빈 목록을 만들지 않도록 읽기 전용으로 확인
        return get().selectedTagsOf(slot.id, s.activeChar).some((x) => x.entryId === entry.id);
      },
      selectedTagsOf: (slotId, char) => {
        const s = get();
        const slot = s.recipe.slots.find((x) => x.id === slotId);
        if (!slot) return [];
        switch (slot.type) {
          case "character": {
            if (isPlaceholder(slot.source)) return [];
            const c = slot.source.data;
            return [...c.appearance, ...c.body.tags, ...Object.values(c.baseOutfit.parts).flat(), ...c.baseOutfit.wearState].filter(Boolean) as SelectedTag[];
          }
          case "scene":
          case "composition":
            return slot.tags;
          case "expression":
            return slot.perCharacter[char ?? s.activeChar] ?? [];
          default:
            return [];
        }
      },
      updateSelected: (slotId, entryId, patch, char) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === slotId) as Slot | undefined;
          const entry = tagDb.lookup(entryId);
          if (!slot || !entry) return;
          const list = targetList(slot, entry, char ?? s.activeChar);
          const sel = list?.find((x) => x.entryId === entryId);
          if (sel) Object.assign(sel, patch);
        }),
      removeSelected: (slotId, entryId, char) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === slotId) as Slot | undefined;
          const entry = tagDb.lookup(entryId);
          if (!slot || !entry) return;
          const list = targetList(slot, entry, char ?? s.activeChar);
          const at = list?.findIndex((x) => x.entryId === entryId) ?? -1;
          if (list && at >= 0) list.splice(at, 1);
        }),
      updateStyle: (patch) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "style");
          if (slot?.type === "style" && !isPlaceholder(slot.source)) Object.assign(slot.source.data, patch);
        }),
      updateSettings: (patch) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "style");
          if (slot?.type === "style" && !isPlaceholder(slot.source)) Object.assign(slot.source.data.settings, patch);
        }),
      updateCharacter: (index, patch) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "character" && x.index === index);
          if (slot?.type !== "character" || isPlaceholder(slot.source)) return;
          const c = slot.source.data;
          if (patch.name !== undefined) c.name = patch.name;
          if (patch.model !== undefined) c.model = patch.model;
          if (patch.heightStep !== undefined) c.body.height.step = patch.heightStep;
          if (patch.characterUC !== undefined) c.characterUC = patch.characterUC;
        }),
      setSceneSentences: (text) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "scene");
          if (slot?.type === "scene") slot.sentences = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
        }),
      setBubbles: (b) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "text");
          if (slot?.type === "text") slot.bubbles = b;
        }),
      moveSlot: (id, dir) =>
        mutate((s) => {
          const i = s.recipe.slots.findIndex((x) => x.id === id);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= s.recipe.slots.length) return;
          const [x] = s.recipe.slots.splice(i, 1);
          s.recipe.slots.splice(j, 0, x);
        }),
      resetRecipe: () =>
        mutate((s) => {
          s.recipe = defaultRecipe();
          s.selectedSlotId = "slot_c1";
        }),
      setCharacterFromTemplate: (index, stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "character" && x.index === index);
          if (slot?.type !== "character") return;
          slot.source = { sourceId: stored.id, sourceUpdatedAt: stored.updatedAt, data: structuredClone(stored.data) };
          slot.enabled = true;
          s.selectedSlotId = slot.id;
          s.activeChar = index;
        }),
      setStyleFromPreset: (stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "style");
          if (slot?.type !== "style") return;
          slot.source = { sourceId: stored.id, sourceUpdatedAt: stored.updatedAt, data: structuredClone(stored.data) };
          slot.enabled = true;
        }),
      refreshFromSource: (slotId, stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === slotId);
          if (!slot || (slot.type !== "character" && slot.type !== "style")) return;
          // 의상·표정 덮어쓰기는 다른 슬롯에 있으므로 그대로 유지된다
          (slot as { source: unknown }).source = { sourceId: stored.id, sourceUpdatedAt: stored.updatedAt, data: structuredClone(stored.data) };
        }),

      refreshToken: async () => {
        const has = await backend.hasToken().catch(() => false);
        set((s) => void (s.hasToken = has));
      },
      refreshAccount: async () => {
        if (get().accountLoading) return;
        set((s) => {
          s.accountLoading = true;
          s.accountError = null;
        });
        try {
          const a = await backend.getAccount();
          set((s) => {
            s.account = a;
            s.accountLoading = false;
          });
        } catch (e) {
          set((s) => {
            s.accountError = String(e);
            s.accountLoading = false;
          });
        }
      },
      generateOne: async () => {
        const { recipe, result } = get();
        if (result.warnings.some((w) => w.kind === "placeholder")) {
          set((s) => void (s.lastError = "빈 자리를 먼저 채워 주세요"));
          return;
        }
        const seed = randomSeed();
        const id = newJobId();
        const body = buildGenerateBody(result.request, seed);
        set((s) => {
          s.lastError = null;
          s.pending[id] = { recipe: structuredClone(recipe), assembled: structuredClone(result.request), seed };
          s.jobs.unshift({ id, status: "queued", seed, label: recipe.name });
        });
        try {
          await backend.enqueue([{ id, body, label: recipe.name }]);
        } catch (e) {
          set((s) => {
            s.lastError = String(e);
            s.jobs = s.jobs.filter((j) => j.id !== id);
            delete s.pending[id];
          });
        }
      },
      onJobEvent: (e) => {
        set((s) => {
          const j = s.jobs.find((x) => x.id === e.id);
          if (!j) return;
          j.status = e.status;
          if (e.waitSecs !== undefined) {
            j.waitSecs = e.waitSecs;
            j.waitStarted = Date.now();
          }
          if (e.path) j.path = e.path;
          if (e.error) j.error = e.error;
        });
        if (e.status === "done" && e.path) {
          const p = get().pending[e.id];
          if (p) {
            addHistory({ id: e.id, jobId: e.id, imagePath: e.path, format: e.format ?? "png", seed: p.seed, recipe: p.recipe, assembled: p.assembled }).catch((err) =>
              set((s) => void (s.lastError = `기록 저장 실패: ${err}`)),
            );
          }
        }
        if (e.status === "done" || e.status === "failed" || e.status === "cancelled") {
          set((s) => void delete s.pending[e.id]);
        }
      },
      setQueue: (q) => {
        const wasBusy = !!get().queue?.running || (get().queue?.pending.length ?? 0) > 0;
        set((s) => void (s.queue = q));
        if (q.pauseReason === "token") void get().refreshToken();
        // 큐가 비었을 때만 잔액을 다시 조회 (변형 생성 사이에 끼어들지 않게)
        if (wasBusy && !q.running && q.pending.length === 0 && get().hasToken) void get().refreshAccount();
      },
    };
  }),
);
