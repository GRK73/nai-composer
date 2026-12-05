import type { CharIndex, CharacterReference, GenSettings, SlotType, TagEntry } from "../model";

/** 태그가 어느 슬롯에서 왔는가 (결과 패널 색·클릭 이동에 씀) */
export interface Origin {
  slotId: string;
  slotType: SlotType | "auto";
  character?: CharIndex;
}

export type BaseSection = "count" | "camera" | "scene" | "action" | "style" | "quality";
export type CharSection = "gender" | "appearance" | "body" | "outfit" | "pose" | "role" | "expression";

export type Target =
  | { field: "base"; section: BaseSection }
  | { field: "char"; character: CharIndex; section: CharSection }
  | { field: "uc" }
  | { field: "charUc"; character: CharIndex };

export interface Candidate {
  /** 보낼 글자 그대로 (가중치 적용 전) */
  text: string;
  /** tag: 태그 하나 · raw: 사용자가 쓴 문자열 그대로 (작가 문자열·UC) · sentence: 문장 레이어 */
  kind: "tag" | "raw" | "sentence";
  entry?: TagEntry;
  weight?: number;
  pinned?: boolean;
  crossUcFor?: CharIndex;
  origin: Origin;
  target: Target;
  /** 제외된 이유 (삭제 아님. 결과 패널에 흐리게 표시) */
  excluded?: string;
}

export interface Warning {
  kind: "conflict" | "exclusive" | "placeholder" | "unknown-tag" | "budget" | "reference" | "info";
  message: string;
  origins: Origin[];
}

export interface LogEntry {
  stage: "collect" | "derive3d" | "visibility" | "conflicts" | "crossUC" | "budget" | "emit";
  message: string;
  origin?: Origin;
}

export interface AssembledCharacter {
  index: CharIndex;
  prompt: string;
  uc: string;
  center?: { x: number; y: number };
}

export interface AssembledReference {
  imagePath: string;
  kind: CharacterReference["kind"];
  strength: number;
  preferSameOutfit?: boolean;
  isSheet?: boolean;
  origin?: Origin;
}

/** 조립 결과 → API 요청 빌더의 입력 */
export interface AssembledRequest {
  base: string;
  uc: string;
  characters: AssembledCharacter[];
  useCoords: boolean;
  references: AssembledReference[];
  settings: GenSettings;
  qualityHint: boolean;
  ucPresetHint: GenSettings["ucPreset"];
}

/** 결과 패널의 한 줄 */
export interface OutputLine {
  text: string;
  crossUcFor?: CharIndex;
  crossUcKey?: string;
  kind: Candidate["kind"];
  origin: Origin;
  excluded?: string;
}

export interface OutputBlock {
  copyText?: string;
  key: string;
  title: string;
  lines: OutputLine[];
}

export interface AssembleResult {
  geometry?: import("../geometry/types").GeometryResult;
  request: AssembledRequest;
  blocks: OutputBlock[];
  warnings: Warning[];
  log: LogEntry[];
  tokens: { estimated: number; limit: number };
}
