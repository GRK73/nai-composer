// 데이터 모델 (명세 v0.6 3장). React·three를 import하지 않는 순수 타입.

import type { GeometryOverride, Scene3D } from "./geometry/types";

export type TagCategory =
  | "appearance"
  | "body"
  | "outfit"
  | "pose"
  | "camera"
  | "expression"
  | "scene"
  | "action"
  | "style"
  | "text";

export type BodyRegion =
  | "hairTop"
  | "face"
  | "eyes"
  | "neck"
  | "chest"
  | "arms"
  | "hands"
  | "waist"
  | "hips"
  | "thighs"
  | "knees"
  | "calves"
  | "feet"
  | "back"
  | "wholeBody";

export type Rating = "all" | "r18";

/** 선택지 하나 (명세 3.1). 모든 자동 기능의 근거. */
export interface TagEntry {
  id: string;
  tag: string;
  nameKo: string;
  aliases: string[];
  chosung: string;
  category: TagCategory;
  subcategory: string;
  rating: Rating;
  group?: string;
  postCount: number;
  regions: BodyRegion[];
  facing: "front" | "back" | "any";
  identity: "high" | "mid" | "low";
  leakProne: boolean;
  colorable: boolean;
  conflicts: string[];
  implies?: string[];
  sentence?: string;
  /** 같은 하위 분류 안에서 하나만 고르는가 (머리 길이 등) */
  exclusive: boolean;
  /** 사용량 1,000건 미만 → 기본 숨김 (명세 4.2) */
  weak: boolean;
  /** 2인 장면에서 source#/target#/mutual# 역할을 줄 수 있는 행위 (애무·오럴·체위·포옹 …) */
  interaction?: boolean;
  /** 선택지 카탈로그 순서. 같은 구간 안에서 프롬프트 순서로 쓴다 (머리 길이 → 스타일 → 앞머리 → 색 …) */
  order?: number;
}

/**
 * 구도·자세 슬롯의 자세·행위 태그를 어디에 넣을지 (2인 장면).
 *  base: Base 공통 · c1/c2: 그 캐릭터 프롬프트에만
 *  c1>c2 / c2>c1: Base에 행위 + 앞쪽 캐릭터 source#행위, 뒤쪽 target#행위 · mutual: Base에 행위 + 양쪽 mutual#행위
 * 비우면 행위는 Base, 자세는 캐릭터 1. 1인 장면이면 역할은 무시하고 Base(자세는 그 캐릭터).
 */
export type TagAssign = "base" | "c1" | "c2" | "c1>c2" | "c2>c1" | "mutual";

export interface SelectedTag {
  entryId: string;
  assign?: TagAssign;
  weight?: number;
  /** colorable 아이템의 색 태그 접두어 ("red") */
  color?: string;
  pinned?: boolean;
}

export interface GenSettings {
  width: number;
  height: number;
  steps: number;
  scale: number;
  cfgRescale: number;
  sampler: string;
  noiseSchedule: string;
  qualityTags: boolean;
  ucPreset: "none" | "light" | "heavy" | "human";
  imageFormat: "png" | "webp";
  transparentBackground?: boolean;
}

export const DEFAULT_SETTINGS: GenSettings = {
  width: 832,
  height: 1216,
  steps: 23,
  scale: 7.0,
  cfgRescale: 0,
  sampler: "k_euler_ancestral",
  noiseSchedule: "karras",
  qualityTags: false,
  ucPreset: "none",
  imageFormat: "png",
};

export type ReferenceKind = "character" | "character&style" | "style" | "costume";

export interface CharacterReference {
  imagePath: string;
  kind: ReferenceKind;
  strength: number;
  preferSameOutfit?: boolean;
  isSheet?: boolean;
}

export type OutfitPart =
  | "top"
  | "collar"
  | "bottom"
  | "legwear"
  | "shoes"
  | "waist"
  | "outer"
  | "headwear"
  | "jewelry"
  | "other";

export interface OutfitSet {
  name: string;
  parts: Partial<Record<OutfitPart, SelectedTag[]>>;
  /** 착용 상태 (일반·성인) */
  wearState: SelectedTag[];
}

export interface CharacterTemplate {
  id: string;
  name: string;
  model: "female" | "male";
  palette: { name: string; hex: string }[];
  appearance: SelectedTag[];
  appearanceSentences: string[];
  /** HEX 색 입력과 거기서 나온 보충 문장 (색 태그 자체는 appearance에 들어감). 명세 5.1.2 */
  colors?: {
    hair?: { hex: string; second?: { hex: string; mode: "gradient" | "streaked" | "inner" } };
    eyes?: { hex: string };
    sentences: string[];
  };
  body: {
    preset: string;
    sliders: Record<string, number>;
    tags: SelectedTag[];
    height: { step: "short" | "normal" | "tall"; fine: number };
  };
  baseOutfit: OutfitSet;
  outfitSets: OutfitSet[];
  characterUC: string[];
  references: CharacterReference[];
  notes: { personality?: string; speech?: string };
  refSyncHash: string;
}

export interface StylePreset {
  id: string;
  name: string;
  /** 매체·선·채색·연도 태그와 작가 문자열. 작가 문자열은 사용자가 쓴 그대로 보낸다 */
  tags: SelectedTag[];
  rawStyle?: string;
  uc: string;
  styleRefs: { imagePath: string; strength: number }[];
  settings: GenSettings;
  sampleImages: string[];
  sourceModel?: string;
}

export type CharIndex = 1 | 2;

export interface Snapshot<T> {
  sourceId: string;
  sourceUpdatedAt: string;
  data: T;
}

export interface Placeholder {
  placeholder: string;
}

export type OutfitReference = Pick<CharacterReference, "imagePath" | "strength">;

export interface OutfitOverride {
  start: "template" | "set" | "empty";
  setName?: string;
  parts?: Partial<Record<OutfitPart, SelectedTag[]>>;
  wearState?: SelectedTag[];
  references?: OutfitReference[];
}

export interface TextBubble {
  speaker?: CharIndex;
  text: string;
  language: "english" | "japanese";
  /** 위치 문장 ("in a speech bubble at the top left") */
  placement?: string;
}

export interface SlotBase {
  id: string;
  enabled: boolean;
  locked: boolean;
}

export type Slot = SlotBase &
  (
    | { type: "style"; source: Snapshot<StylePreset> | Placeholder }
    | { type: "character"; index: CharIndex; source: Snapshot<CharacterTemplate> | Placeholder; useReferences?: boolean }
    | { type: "scene"; tags: SelectedTag[]; sentences: string[] }
    | { type: "composition"; pins: string[]; removed: string[]; picks: Record<string, string>; tags: SelectedTag[]; geometry?: GeometryOverride }
    | { type: "outfit"; perCharacter: Partial<Record<CharIndex, OutfitOverride>> }
    | { type: "expression"; perCharacter: Partial<Record<CharIndex, SelectedTag[]>> }
    | { type: "text"; bubbles: TextBubble[] }
  );

export type SlotType = Slot["type"];

export interface SheetLayout {
  character: CharIndex;
  boxes: { x: number; y: number; addTags: string[]; sentence?: string }[];
}

export interface VariationPlan {
  axes: { slotId: string; character?: CharIndex; options: SelectedTag[][]; group?: "stage" }[];
  seeds: number[];
}

export const RECIPE_SCHEMA_VERSION = 1;

export interface SceneRecipe {
  schemaVersion: number;
  id: string;
  name: string;
  fromTemplate?: string;
  slots: Slot[];
  scene3d?: Scene3D;
  sheetLayout?: SheetLayout;
  suppressReferences?: boolean;
  crossUc?: { excluded: Partial<Record<CharIndex, string[]>>; limit?: number };
  settingsOverride?: Partial<GenSettings>;
  variation?: VariationPlan;
  /** 기록에서 다시 열거나 시드를 고정할 때 사용한다. */
  seed?: number;
}

export interface ScenePlaceholder {
  key: string;
  kind: "character" | "style";
  hint?: string;
  model?: CharacterTemplate["model"];
}

export interface SceneTemplate {
  schemaVersion: number;
  id: string;
  name: string;
  description?: string;
  thumbnail?: string;
  builtIn: boolean;
  hidden: boolean;
  order: number;
  recipe: SceneRecipe;
  placeholders: ScenePlaceholder[];
  createdAt: string;
  updatedAt: string;
}

export function isPlaceholder(s: Snapshot<unknown> | Placeholder): s is Placeholder {
  return (s as Placeholder).placeholder !== undefined;
}
