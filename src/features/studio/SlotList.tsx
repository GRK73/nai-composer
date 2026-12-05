// 왼쪽: 레시피 슬롯 목록 (켜기/끄기 · 잠금 · 순서)

import { useState } from "react";
import { useStudio } from "../../store/studio";
import { useLibrary } from "../../store/library";
import { TemplateDialog } from "./TemplateDialog";
import { pendingPlaceholders } from "../../core/scenes";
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
    case "outfit":
      return Object.values(slot.perCharacter).flatMap((outfit) => [...Object.values(outfit.parts ?? {}).flat(), ...(outfit.wearState ?? [])]);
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
  const rename = useStudio((s) => s.renameRecipe);
  const templateDraft = useStudio((s) => s.templateDraft);
  const save = useLibrary((s) => s.saveRecipe);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState("");
  const [over, setOver] = useState("");

  return (
    <div className="panel slots">
      <div className="recipe-head">
        {templateDraft ? <h2>템플릿 편집</h2> : <input aria-label="씬 레시피 이름" value={recipe.name} onChange={(e) => { rename(e.target.value); setMessage(""); }} />}
        <button onClick={() => { reset(); setMessage(""); }} title="새 레시피로 비우기">새로</button>
      </div>
      <div className="row recipe-actions">
        {!templateDraft && <button disabled={!recipe.name.trim() || pendingPlaceholders(recipe)}
          onClick={() => void save({ ...recipe, name: recipe.name.trim() })
            .then(() => setMessage("씬 레시피를 저장했습니다.")).catch((e) => setMessage(String(e)))}>레시피 저장</button>}
        <button onClick={() => setTemplateOpen(true)}>{templateDraft ? "템플릿 저장" : "템플릿으로 저장"}</button>
      </div>
      {message && <p className="small" role="status">{message}</p>}
      {templateOpen && <TemplateDialog close={() => setTemplateOpen(false)} />}
      <ul>
        {recipe.slots.map((slot, i) => (
          <li key={slot.id} className={`${slot.id === selected ? "on" : ""} ${slot.enabled ? "" : "off"} ${over === slot.id ? "drop-target" : ""}`}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setOver(slot.id);
            }}
            onDrop={(e) => {
              if (!dragging) return;
              e.preventDefault();
              move(dragging, i);
              setOver("");
              setDragging("");
            }}>
            <span className="drag-handle" draggable title="끌어서 순서 바꾸기" aria-hidden="true"
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", slot.id);
                setDragging(slot.id);
              }}
              onDragEnd={() => { setDragging(""); setOver(""); }}>⋮⋮</span>
            <span className="swatch" style={{ background: slotColor(slot) }} />
            <button className="slot-name" onClick={() => select(slot.id)}>
              {slotTitle(slot)}
              {isAdult(slot) && <span className="badge adult">성인</span>}
            </button>
            <span className="slot-tools">
              <button title="위로" disabled={i === 0} onClick={() => move(slot.id, i - 1)}>
                ↑
              </button>
              <button title="아래로" disabled={i === recipe.slots.length - 1} onClick={() => move(slot.id, i + 1)}>
                ↓
              </button>
              <button title={slot.locked ? "잠금 풀기" : "잠금 (변형 생성 때 고정)"} className={slot.locked ? "on" : ""} aria-pressed={slot.locked} onClick={() => lock(slot.id)}>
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
