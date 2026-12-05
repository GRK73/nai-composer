// 체형 (명세 5.1.3): 프리셋 + 단계 슬라이더(사이 값은 가중치). 3D와 연동하지 않는다 (키 배율만 예외, 5.1.3 표).

import { stepWeight } from "./assemble/weight";
import type { CharacterTemplate } from "./model";

export const BREAST_STEPS = ["flat chest", "small breasts", "medium breasts", "large breasts", "huge breasts", "gigantic breasts"];
export const BREAST_LABELS = ["납작", "작음", "보통", "큼", "아주 큼", "거대"];

export interface BodyPreset {
  id: string;
  nameKo: string;
  model: "female" | "male" | "any";
  /** 모델별 태그 (any 프리셋은 female/male이 다를 수 있음) */
  tags: { female?: string[]; male?: string[] };
  breasts?: number;
  height?: "short" | "normal" | "tall";
  /** 카드 실루엣 비율 (어깨·허리·골반 폭, 0~1) */
  silhouette: { shoulder: number; waist: number; hip: number };
}

export const BODY_PRESETS: BodyPreset[] = [
  { id: "slender", nameKo: "슬렌더", model: "female", tags: { female: ["skinny", "narrow waist"] }, breasts: 1, silhouette: { shoulder: 0.7, waist: 0.42, hip: 0.66 } },
  { id: "voluptuous", nameKo: "육덕", model: "female", tags: { female: ["curvy", "plump", "thick thighs"] }, breasts: 3.5, silhouette: { shoulder: 0.8, waist: 0.62, hip: 0.95 } },
  { id: "athletic", nameKo: "건강미", model: "any", tags: { female: ["toned", "abs"], male: ["toned", "abs"] }, breasts: 2, silhouette: { shoulder: 0.82, waist: 0.56, hip: 0.74 } },
  { id: "glamour", nameKo: "글래머", model: "female", tags: { female: ["curvy", "wide hips"] }, breasts: 3, silhouette: { shoulder: 0.78, waist: 0.5, hip: 0.92 } },
  { id: "petite", nameKo: "아담", model: "female", tags: { female: [] }, breasts: 1, height: "short", silhouette: { shoulder: 0.66, waist: 0.5, hip: 0.66 } },
  { id: "muscular", nameKo: "근육질", model: "any", tags: { female: ["muscular female", "abs"], male: ["muscular male", "abs", "broad shoulders"] }, breasts: 2, silhouette: { shoulder: 0.98, waist: 0.66, hip: 0.76 } },
  { id: "slim-male", nameKo: "마른 체형", model: "male", tags: { male: ["skinny"] }, silhouette: { shoulder: 0.78, waist: 0.56, hip: 0.6 } },
  { id: "average", nameKo: "보통", model: "any", tags: { female: [], male: [] }, breasts: 2, silhouette: { shoulder: 0.8, waist: 0.58, hip: 0.74 } },
];

export function presetsFor(model: CharacterTemplate["model"]): BodyPreset[] {
  return BODY_PRESETS.filter((p) => p.model === "any" || p.model === model);
}

/** 가슴 슬라이더 값 → 태그 + 가중치 (여성 모델만) */
export function breastTag(t: CharacterTemplate): { tag: string; weight?: number } | undefined {
  if (t.model !== "female") return undefined;
  const v = t.body.sliders.breasts;
  if (v === undefined || Number.isNaN(v)) return undefined;
  return stepWeight(v, BREAST_STEPS);
}
