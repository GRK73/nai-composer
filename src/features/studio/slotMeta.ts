// 슬롯 색·이름 (CLAUDE.md 6.1: 그림체 보라 · 캐릭터1 파랑 · 캐릭터2 청록 · 장면 노랑 · 구도·자세 주황 · 의상 초록 · 표정 분홍 · 텍스트 회색)

import type { Origin } from "../../core/assemble/types";
import { isPlaceholder, type Slot, type TagCategory } from "../../core/model";

export const SLOT_COLOR = {
  style: "var(--c-style)",
  char1: "var(--c-char1)",
  char2: "var(--c-char2)",
  scene: "var(--c-scene)",
  composition: "var(--c-comp)",
  outfit: "var(--c-outfit)",
  expression: "var(--c-expr)",
  text: "var(--c-text)",
  auto: "var(--c-auto)",
} as const;

export function slotColor(slot: Pick<Slot, "type"> & { index?: number }): string {
  if (slot.type === "character") return slot.index === 2 ? SLOT_COLOR.char2 : SLOT_COLOR.char1;
  return SLOT_COLOR[slot.type];
}

export function originColor(o: Origin): string {
  if (o.slotType === "character") return o.character === 2 ? SLOT_COLOR.char2 : SLOT_COLOR.char1;
  return SLOT_COLOR[o.slotType];
}

export function slotTitle(slot: Slot): string {
  switch (slot.type) {
    case "style":
      return isPlaceholder(slot.source) ? "그림체 · (빈 자리)" : `그림체 · ${slot.source.data.name}`;
    case "character":
      return isPlaceholder(slot.source) ? `캐릭터 ${slot.index} · (빈 자리)` : `캐릭터 ${slot.index} · ${slot.source.data.name}`;
    case "scene":
      return "장면 · 배경·조명";
    case "composition":
      return "구도·자세";
    case "outfit":
      return "의상";
    case "expression":
      return "표정";
    case "text":
      return "텍스트·말풍선";
  }
}

/** 슬롯 종류별로 고를 수 있는 태그 분류 */
export const SLOT_CATEGORIES: Partial<Record<Slot["type"], TagCategory[]>> = {
  character: ["appearance", "outfit"],
  scene: ["scene"],
  composition: ["camera", "pose", "action"],
  expression: ["expression"],
};

export const CATEGORY_LABEL: Record<TagCategory, string> = {
  appearance: "외형",
  body: "체형",
  outfit: "의상",
  pose: "자세",
  camera: "구도",
  expression: "표정",
  scene: "장면",
  action: "행위·상태",
  style: "그림체",
  text: "텍스트",
};
