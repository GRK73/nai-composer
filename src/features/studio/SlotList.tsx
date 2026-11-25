// 왼쪽: 레시피 슬롯 목록 (켜기/끄기 · 잠금 · 순서)

import { useStudio } from "../../store/studio";
import { tagDb } from "../../data/loadTagDb";
import { isPlaceholder, type Slot, type SelectedTag } from "../../core/model";
import { slotColor, slotTitle } from "./slotMeta";

function tagsOf(slot: Slot): SelectedTag[] {
  switch (slot.type) {
    case "character":
      if (isPlaceholder(slot.source)) return [];
      return [...slot.source.data.appearance, ...Object.values(slot.source.data.baseOutfit.parts).flat(), ...slot.source.data.baseOutfit.wearState].filter(Boolean) as SelectedTag[];
    case "scene":
    case "composition":
      return slot.tags;
    case "expression":
      return Object.values(slot.perCharacter).flat().filter(Boolean) as SelectedTag[];
    default:
      return [];
  }
}

/** 성인 배지는 저장하지 않고 rating에서 계산 (명세 3.4) */
function isAdult(slot: Slot): boolean {
  return tagsOf(slot).some((t) => tagDb.lookup(t.entryId)?.rating === "r18");
}

export function SlotList() {
  const recipe = useStudio((s) => s.recipe);
  const selected = useStudio((s) => s.selectedSlotId);
  const select = useStudio((s) => s.selectSlot);
  const toggle = useStudio((s) => s.toggleSlotEnabled);
  const lock = useStudio((s) => s.toggleSlotLocked);
  const move = useStudio((s) => s.moveSlot);
  const reset = useStudio((s) => s.resetRecipe);

  return (
    <div className="panel slots">
      <div className="recipe-head">
        <h2>{recipe.name}</h2>
        <button onClick={reset} title="새 레시피로 비우기">새로</button>
      </div>
      <p className="muted small">저장·템플릿은 M3에서 들어옵니다.</p>
      <ul>
        {recipe.slots.map((slot, i) => (
          <li key={slot.id} className={`${slot.id === selected ? "on" : ""} ${slot.enabled ? "" : "off"}`}>
            <span className="swatch" style={{ background: slotColor(slot) }} />
            <button className="slot-name" onClick={() => select(slot.id)}>
              {slotTitle(slot)}
              {isAdult(slot) && <span className="badge adult">성인</span>}
            </button>
            <span className="slot-tools">
              <button title="위로" disabled={i === 0} onClick={() => move(slot.id, -1)}>
                ↑
              </button>
              <button title="아래로" disabled={i === recipe.slots.length - 1} onClick={() => move(slot.id, 1)}>
                ↓
              </button>
              <button title={slot.locked ? "잠금 풀기" : "잠금 (변형 생성 때 고정)"} className={slot.locked ? "on" : ""} onClick={() => lock(slot.id)}>
                {slot.locked ? "🔒" : "🔓"}
              </button>
              <input type="checkbox" checked={slot.enabled} onChange={() => toggle(slot.id)} title="켜기/끄기" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
