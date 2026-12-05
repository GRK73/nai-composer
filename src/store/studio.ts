// 스튜디오 상태 (Zustand + immer). 레시피 편집·조립 결과·생성 작업.

import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { assemble } from "../core/assemble";
import { DEFAULT_CROSS_UC_LIMIT, MAX_CROSS_UC_LIMIT } from "../core/assemble/crossUC";
import { referenceSyncHash, SHEET_CANDIDATE_COUNT } from "../core/sheets";
import type { AssembleResult, AssembledRequest } from "../core/assemble/types";
import { buildGenerateBody, randomSeed } from "../core/api/request";
import {
  isPlaceholder,
  type CharIndex,
  type CharacterTemplate,
  type OutfitOverride,
  type OutfitReference,
  type SceneRecipe,
  type SceneTemplate,
  type SheetLayout,
  type SelectedTag,
  type Slot,
  type StylePreset,
  type TagEntry,
  type TextBubble,
  type VariationPlan,
} from "../core/model";
import type { GeometryOverride, GeometryResult, Scene3D } from "../core/geometry/types";
import { validScene } from "../core/geometry/scene";
import { getOutfitTagList } from "../core/outfit";
import { createReferenceSheet, defaultRecipe, pendingPlaceholders, snapshot } from "../core/scenes";
import { DEFAULT_VARIATION_LIMIT, expandVariations, MAX_VARIATION_LIMIT } from "../core/variation";
import { tagDb } from "../data/loadTagDb";
import { backend, newJobId, type JobEvent, type QueueSnapshot, type Account } from "../lib/backend";
import { addHistory, readSetting, writeSetting } from "../lib/db";
import type { Stored } from "../lib/repo";

export interface JobView {
  id: string;
  status: JobEvent["status"];
  label?: string;
  waitSecs?: number;
  waitStarted?: number;
  path?: string;
  error?: string;
  seed: number;
  sheet?: { characterId: string; group: string; hash: string };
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
      if (entry.category === "outfit") return getOutfitTagList(c.baseOutfit, entry);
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
  templateDraft: SceneTemplate | null;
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
  submitting: boolean;
  variationLimit: number;
  historyRevision: number;
  crossUcLimit: number;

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
  moveSlot: (id: string, index: number) => void;
  resetRecipe: () => void;
  openRecipe: (recipe: SceneRecipe) => void;
  editTemplate: (template: SceneTemplate) => void;
  renameRecipe: (name: string) => void;
  setSeed: (seed?: number) => void;
  setVariation: (plan: VariationPlan) => void;
  setOutfit: (index: CharIndex, value?: OutfitOverride) => void;
  setOutfitReferences: (index: CharIndex, references: OutfitReference[]) => void;
  keepSnapshot: (slotId: string, updatedAt: string) => void;
  setScene3D: (scene?: Scene3D) => void;
  setGeometryOverride: (override: GeometryOverride) => void;
  setSheetLayout: (layout?: SheetLayout) => void;
  setSheetReferences: (enabled: boolean) => void;
  toggleCharacterReferences: (id: string) => void;
  toggleCrossUc: (index: CharIndex, text: string) => void;
  loadGenerationSettings: () => Promise<void>;
  setCrossUcLimit: (limit: number) => Promise<void>;
  setVariationLimit: (limit: number) => Promise<void>;
  /** 저장된 템플릿을 복사해서 캐릭터 슬롯에 넣는다 (참조가 아니라 복사본) */
  setCharacterFromTemplate: (index: CharIndex, stored: Stored<CharacterTemplate>) => void;
  setStyleFromPreset: (stored: Stored<StylePreset>) => void;
  /** 원본 템플릿·프리셋이 바뀌었을 때 슬롯의 복사본을 최신으로 바꾼다 */
  refreshFromSource: (slotId: string, stored: Stored<CharacterTemplate> | Stored<StylePreset>) => void;

  refreshToken: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  generateOne: () => Promise<void>;
  generateReferenceSheet: (character: CharacterTemplate, style?: StylePreset) => Promise<void>;
  generateStyleTest: (style: StylePreset) => Promise<void>;
  generateVariations: (plan: VariationPlan) => Promise<void>;
  onJobEvent: (e: JobEvent) => void;
  setQueue: (q: QueueSnapshot) => void;
}

function reassemble(recipe: SceneRecipe, crossUcLimit = DEFAULT_CROSS_UC_LIMIT, previousGeometry?: GeometryResult["camera"]): AssembleResult {
  return assemble(recipe, tagDb.lookup, { crossUcLimit, previousGeometry });
}

export const useStudio = create<StudioState>()(
  immer((set, get) => {
    const mutate = (fn: (s: StudioState) => void, keepGeometry = true) =>
      set((s) => {
        const previous = keepGeometry ? s.result.geometry?.camera : undefined;
        fn(s as StudioState);
        (s as StudioState).result = reassemble(s.recipe as SceneRecipe, s.crossUcLimit, previous);
      });
    const submit = async (plans: Pending[], sheet?: JobView["sheet"]) => {
      if (get().submitting) throw new Error("이미 큐에 작업을 넣고 있습니다.");
      if (plans.some(({ recipe }) => pendingPlaceholders(recipe))) throw new Error("빈 자리를 먼저 채워 주세요.");
      if (plans.some(({ recipe, assembled }) => recipe.sheetLayout && !assembled.characters.length)) throw new Error("시트에 반복할 캐릭터 슬롯을 켜 주세요.");
      const jobs = plans.map((plan, i) => ({
        id: newJobId(),
        plan: structuredClone(plan),
        label: plans.length > 1 ? `${plan.recipe.name} · ${i + 1}/${plans.length}` : plan.recipe.name,
        body: buildGenerateBody(plan.assembled, plan.seed),
        referenceAssets: plan.assembled.references.map((ref) => ref.imagePath),
      }));
      const ids = new Set(jobs.map((job) => job.id));
      set((s) => {
        s.submitting = true;
        s.lastError = null;
        for (const { id, plan } of jobs) s.pending[id] = plan;
        s.jobs.unshift(...jobs.map(({ id, label, plan }) => ({ id, label, seed: plan.seed, status: "queued" as const, sheet })));
      });
      try {
        await backend.enqueue(jobs.map(({ id, label, body, referenceAssets }) => ({ id, label, body, referenceAssets })));
      } catch (error) {
        set((s) => {
          s.jobs = s.jobs.filter((job) => !ids.has(job.id));
          for (const id of ids) delete s.pending[id];
        });
        throw error;
      } finally {
        set((s) => void (s.submitting = false));
      }
    };
    const initial = defaultRecipe();
    return {
      recipe: initial,
      templateDraft: null,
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
      submitting: false,
      variationLimit: DEFAULT_VARIATION_LIMIT,
      historyRevision: 0,
      crossUcLimit: DEFAULT_CROSS_UC_LIMIT,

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
          if (!slot) return;
          slot.enabled = !slot.enabled;
          if (slot.type === "character" && !slot.enabled && s.activeChar === slot.index) {
            const active = s.recipe.slots.find((x) => x.type === "character" && x.enabled);
            if (active?.type === "character") s.activeChar = active.index;
          }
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
      moveSlot: (id, index) =>
        mutate((s) => {
          const from = s.recipe.slots.findIndex((slot) => slot.id === id);
          if (from < 0 || index < 0 || index >= s.recipe.slots.length || from === index) return;
          const [slot] = s.recipe.slots.splice(from, 1);
          s.recipe.slots.splice(index, 0, slot);
        }),
      resetRecipe: () => get().openRecipe(defaultRecipe()),
      openRecipe: (recipe) =>
        mutate((s) => {
          s.recipe = structuredClone(recipe);
          s.templateDraft = null;
          const first = recipe.slots.find((slot) => slot.type === "character" && slot.enabled) ?? recipe.slots[0];
          s.selectedSlotId = first?.id ?? "";
          s.activeChar = first?.type === "character" ? first.index : 1;
          s.lastError = null;
        }, false),
      editTemplate: (template) => {
        get().openRecipe(template.recipe);
        set({ templateDraft: structuredClone(template) });
      },
      renameRecipe: (name) => set((s) => void (s.recipe.name = name)),
      setSeed: (seed) => set((s) => void (s.recipe.seed = seed)),
      setVariation: (plan) => set((s) => void (s.recipe.variation = structuredClone(plan))),
      setOutfit: (index, value) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "outfit");
          if (slot?.type !== "outfit") return;
          if (value) slot.perCharacter[index] = value;
          else delete slot.perCharacter[index];
        }),
      setOutfitReferences: (index, references) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((row) => row.type === "outfit");
          if (slot?.type !== "outfit") return;
          const current = slot.perCharacter[index];
          if (references.length) slot.perCharacter[index] = { ...current, start: current?.start ?? "template", references };
          else if (current) delete current.references;
        }),
      keepSnapshot: (slotId, updatedAt) =>
        set((s) => {
          const slot = s.recipe.slots.find((x) => x.id === slotId);
          if (slot && (slot.type === "style" || slot.type === "character") && !isPlaceholder(slot.source)) slot.source.sourceUpdatedAt = updatedAt;
        }),
      setScene3D: (scene) =>
        mutate((s) => {
          if (scene && !validScene(scene)) return;
          if (scene && s.recipe.sheetLayout) return;
          s.recipe.scene3d = scene;
        }),
      setGeometryOverride: (override) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((row) => row.type === "composition");
          if (slot?.type === "composition") slot.geometry = override;
        }),
      setSheetLayout: (layout) =>
        mutate((s) => {
          s.recipe.sheetLayout = layout;
          if (layout) {
            delete s.recipe.scene3d;
            s.activeChar = layout.character;
          } else {
            delete s.recipe.suppressReferences;
          }
        }),
      setSheetReferences: (enabled) => mutate((s) => void (s.recipe.suppressReferences = !enabled)),
      toggleCharacterReferences: (id) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((row) => row.type === "character" && row.id === id);
          if (slot?.type === "character") slot.useReferences = slot.useReferences === false;
        }),
      toggleCrossUc: (index, text) =>
        mutate((s) => {
          s.recipe.crossUc ??= { excluded: {} };
          s.recipe.crossUc.excluded ??= {};
          const list = s.recipe.crossUc.excluded[index] ?? [];
          s.recipe.crossUc.excluded[index] = list.includes(text) ? list.filter((value) => value !== text) : [...list, text];
        }),
      loadGenerationSettings: async () => {
        const [savedVariation, savedCross] = await Promise.all([readSetting("variationLimit"), readSetting("crossUcLimit")]);
        mutate((s) => {
          const variation = Number(savedVariation);
          const cross = Number(savedCross);
          if (savedVariation !== null && Number.isInteger(variation) && variation >= 1 && variation <= MAX_VARIATION_LIMIT) s.variationLimit = variation;
          if (savedCross !== null && Number.isInteger(cross) && cross >= 0 && cross <= MAX_CROSS_UC_LIMIT) s.crossUcLimit = cross;
        });
      },
      setCrossUcLimit: async (limit) => {
        if (!Number.isInteger(limit) || limit < 0 || limit > MAX_CROSS_UC_LIMIT) {
          throw new Error(`자동 UC 상한은 0~${MAX_CROSS_UC_LIMIT}개 사이의 정수여야 합니다.`);
        }
        await writeSetting("crossUcLimit", String(limit));
        mutate((s) => void (s.crossUcLimit = limit));
      },
      setVariationLimit: async (limit) => {
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_VARIATION_LIMIT) {
          throw new Error(`상한은 1~${MAX_VARIATION_LIMIT}장 사이의 정수여야 합니다.`);
        }
        await writeSetting("variationLimit", String(limit));
        set({ variationLimit: limit });
      },
      setCharacterFromTemplate: (index, stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "character" && x.index === index);
          if (slot?.type !== "character") return;
          slot.source = snapshot(stored);
          slot.enabled = true;
          slot.locked = true;
          s.selectedSlotId = slot.id;
          s.activeChar = index;
        }),
      setStyleFromPreset: (stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.type === "style");
          if (slot?.type !== "style") return;
          slot.source = snapshot(stored);
          slot.enabled = true;
        }),
      refreshFromSource: (slotId, stored) =>
        mutate((s) => {
          const slot = s.recipe.slots.find((x) => x.id === slotId);
          if (!slot || (slot.type !== "character" && slot.type !== "style")) return;
          // 의상·표정 덮어쓰기는 다른 슬롯에 있으므로 그대로 유지된다
          if (slot.type === "character" && "model" in stored.data) slot.source = snapshot({ data: stored.data, updatedAt: stored.updatedAt });
          if (slot.type === "style" && "settings" in stored.data) slot.source = snapshot({ data: stored.data, updatedAt: stored.updatedAt });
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
        const seed = recipe.seed ?? randomSeed();
        try {
          await submit([{ recipe: { ...recipe, seed, variation: undefined }, assembled: result.request, seed }]);
        } catch (e) {
          set({ lastError: String(e) });
        }
      },
      generateReferenceSheet: async (character, style) => {
        const recipe = createReferenceSheet(character, style);
        const assembled = reassemble(recipe).request;
        const plans = Array.from({ length: SHEET_CANDIDATE_COUNT }, () => {
          const seed = randomSeed();
          return { recipe: { ...recipe, seed }, assembled, seed };
        });
        await submit(plans, { characterId: character.id, group: recipe.id, hash: referenceSyncHash(character) });
      },
      generateStyleTest: async (style) => {
        const recipe = structuredClone(get().recipe);
        const slot = recipe.slots.find((row) => row.type === "style");
        if (slot?.type !== "style") throw new Error("먼저 스튜디오에 그림체 슬롯을 넣어 주세요.");
        slot.enabled = true;
        slot.source = snapshot({ data: style, updatedAt: "" });
        const seed = recipe.seed ?? randomSeed();
        await submit([{ recipe: { ...recipe, seed, variation: undefined }, seed, assembled: reassemble(recipe, get().crossUcLimit).request }]);
      },
      generateVariations: async (plan) => {
        const { recipe, variationLimit } = get();
        try {
          const variants = expandVariations(recipe, plan, variationLimit, tagDb.lookup);
          await submit(variants.map((variant) => ({ ...variant, assembled: reassemble(variant.recipe, get().crossUcLimit, get().result.geometry?.camera).request })));
        } catch (e) {
          set({ lastError: String(e) });
          throw e;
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
            void addHistory({ id: e.id, jobId: e.id, imagePath: e.path, format: e.format ?? "png", seed: p.seed, recipe: p.recipe, assembled: p.assembled })
              .then(() => set((s) => void s.historyRevision++))
              .catch((err) => set({ lastError: `기록 저장 실패: ${err}` }));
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
