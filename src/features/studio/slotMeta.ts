// 슬롯 색·이름 (CLAUDE.md 6.1: 그림체 보라 · 캐릭터1 파랑 · 캐릭터2 청록 · 장면 노랑 · 구도·자세 주황 · 의상 초록 · 표정 분홍 · 텍스트 회색)

import type { Origin } from "../../core/assemble/types";
import { isPlaceholder, type Slot, type TagAssign, type TagCategory, type TagEntry } from "../../core/model";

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

/**
 * 구도·자세 칩에서 고를 수 있는 넣을 곳·역할 (2인 장면에서만). 값 ""는 기본값(행위 → Base, 자세 → 캐릭터 1).
 * names: 캐릭터 1·2 이름 (보기용)
 */
export function assignOptions(entry: TagEntry, names: Partial<Record<1 | 2, string>>): { value: TagAssign | ""; label: string }[] | undefined {
  const n1 = names[1];
  const n2 = names[2];
  if (!n1 || !n2) return undefined;
  if (entry.category === "pose" && !entry.interaction) {
    return [{ value: "", label: `${n1}에게` }, { value: "c2", label: `${n2}에게` }];
  }
  if (entry.category !== "action" && !entry.interaction) return undefined;
  const out: { value: TagAssign | ""; label: string }[] = [
    { value: "", label: "공통 (Base)" },
    { value: "c1", label: `${n1}만` },
    { value: "c2", label: `${n2}만` },
  ];
  if (entry.interaction) {
    out.push(
      { value: "c1>c2", label: `${n1} → ${n2}` },
      { value: "c2>c1", label: `${n2} → ${n1}` },
      { value: "mutual", label: "서로 (mutual)" },
    );
  }
  return out;
}
