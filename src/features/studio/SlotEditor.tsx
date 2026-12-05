// 가운데: 선택한 슬롯 편집 (명세 5.3).
// 캐릭터 외형·체형은 빌더에서 편집하고 스튜디오에는 복사본을 넣는다.

import { useState } from "react";
import { isPlaceholder, type CharIndex, type Slot, type StylePreset, type TagEntry } from "../../core/model";
import { newId } from "../../lib/repo";
import { useCharacter } from "../../store/character";
import { useLibrary } from "../../store/library";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";
import { SelectedChips } from "../common/SelectedChips";
import { TagPicker } from "../common/TagPicker";
import { StyleForm } from "../style/StyleForm";
import { Composition3D } from "./Composition3D";
import { SheetEditor } from "./SheetEditor";
import { OutfitEditor } from "./OutfitEditor";
import { SLOT_CATEGORIES, assignOptions, slotColor, slotTitle } from "./slotMeta";

/** 장면·구도·표정 슬롯의 칩 편집 */
function SlotChips({ slotId, char, roles }: { slotId: string; char?: CharIndex; roles?: boolean }) {
  const recipe = useStudio((s) => s.recipe); // 선택이 바뀌면 다시 그림
  const list = useStudio((s) => s.selectedTagsOf)(slotId, char);
  const update = useStudio((s) => s.updateSelected);
  const remove = useStudio((s) => s.removeSelected);
  // 2인 장면이면 자세·행위 칩마다 넣을 곳·역할(source#/target#/mutual#)을 고른다
  const names: Partial<Record<1 | 2, string>> = {};
  if (roles) {
    for (const c of recipe.slots) {
      if (c.type === "character" && c.enabled) names[c.index] = isPlaceholder(c.source) ? `캐릭터 ${c.index}` : c.source.data.name;
    }
  }
  return (
    <SelectedChips
      list={list}
      onChange={(id, p) => update(slotId, id, p, char)}
      onRemove={(id) => remove(slotId, id, char)}
      assignOptions={roles ? (e) => assignOptions(e, names) : undefined}
    />
  );
}

function SlotPicker({ slot }: { slot: Slot }) {
  useStudio((s) => s.recipe);
  const toggle = useStudio((s) => s.toggleTag);
  const isSelected = useStudio((s) => s.isSelected);
  return <TagPicker categories={SLOT_CATEGORIES[slot.type]!} isSelected={(e: TagEntry) => isSelected(e)} onToggle={toggle} />;
}

function CharTabs() {
  const recipe = useStudio((s) => s.recipe);
  const active = useStudio((s) => s.activeChar);
  const setActive = useStudio((s) => s.setActiveChar);
  const chars = recipe.slots.filter((s): s is Extract<Slot, { type: "character" }> => s.type === "character" && s.enabled && (!recipe.sheetLayout || s.index === recipe.sheetLayout.character));
  return (
    <div className="tabs small">
      {chars.map((c) => (
        <button key={c.id} className={active === c.index ? "on" : ""} onClick={() => setActive(c.index)} style={{ borderColor: slotColor(c) }}>
          {slotTitle(c)}
        </button>
      ))}
    </div>
  );
}

function StyleEditor({ slot }: { slot: Extract<Slot, { type: "style" }> }) {
  const updateStyle = useStudio((s) => s.updateStyle);
  const updateSettings = useStudio((s) => s.updateSettings);
  const setFromPreset = useStudio((s) => s.setStyleFromPreset);
  const refresh = useStudio((s) => s.refreshFromSource);
  const keep = useStudio((s) => s.keepSnapshot);
  const styles = useLibrary((s) => s.styles);
  const saveStyle = useLibrary((s) => s.saveStyle);
  const [msg, setMsg] = useState<string | null>(null);
  const src = isPlaceholder(slot.source) ? null : slot.source;
  const stored = styles.find((s) => s.id === src?.sourceId);
  const changed = src && stored && stored.updatedAt !== src.sourceUpdatedAt;
  const saveAsNew = async () => {
    if (!src) return;
    const p: StylePreset = { ...structuredClone(src.data), id: newId("style"), name: src.data.name === "기본 그림체" ? "새 그림체" : `${src.data.name} 복사본` };
    const row = await saveStyle(p);
    setFromPreset(row);
    setMsg(`"${row.name}" 프리셋으로 저장했습니다`);
  };
  const overwrite = async () => {
    if (!src || !stored) return;
    const row = await saveStyle({ ...structuredClone(src.data), id: stored.id });
    setFromPreset(row);
    setMsg(`"${row.name}" 프리셋을 덮어썼습니다`);
  };
  return (
    <>
      <div className="row">
        <label>
          그림체 프리셋
          <select
            value={stored ? stored.id : ""}
            onChange={(e) => {
              const row = styles.find((s) => s.id === e.target.value);
              if (row) setFromPreset(row);
            }}
          >
            <option value="">{stored ? "" : `(저장 안 됨) ${src?.data.name ?? "빈 자리"}`}</option>
            {styles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {src && <button onClick={() => void saveAsNew()}>새 프리셋으로 저장</button>}
        {stored && <button onClick={() => void overwrite()}>프리셋 덮어쓰기</button>}
      </div>
      {changed && (
        <p className="notice">
          원본 프리셋이 바뀌었어요. <button onClick={() => refresh(slot.id, stored!)}>반영</button>{" "}
          <button onClick={() => keep(slot.id, stored.updatedAt)}>그대로</button>
        </p>
      )}
      {msg && <p className="small">{msg}</p>}
      <p className="muted small">여기서 고친 내용은 이 장면의 복사본에만 들어갑니다. 프리셋에 남기려면 저장하세요.</p>
      {src && <StyleForm preset={src.data} onChange={updateStyle} onSettings={updateSettings} />}
    </>
  );
}

function CharacterEditor({ slot }: { slot: Extract<Slot, { type: "character" }> }) {
  const characters = useLibrary((s) => s.characters);
  const setFromTemplate = useStudio((s) => s.setCharacterFromTemplate);
  const refresh = useStudio((s) => s.refreshFromSource);
  const keep = useStudio((s) => s.keepSnapshot);
  const result = useStudio((s) => s.result);
  const toggleReferences = useStudio((s) => s.toggleCharacterReferences);
  const openInBuilder = useCharacter((s) => s.open);
  const go = useNav((s) => s.go);
  const src = isPlaceholder(slot.source) ? null : slot.source;
  const stored = characters.find((c) => c.id === src?.sourceId);
  const changed = src && stored && stored.updatedAt !== src.sourceUpdatedAt;
  const block = result.blocks.find((b) => b.key === `char${slot.index}`);
  return (
    <div className="form">
      <div className="row">
        <label>
          캐릭터 템플릿
          <select
            value={stored ? stored.id : ""}
            onChange={(e) => {
              const row = characters.find((c) => c.id === e.target.value);
              if (row) setFromTemplate(slot.index, row);
            }}
          >
            <option value="">{stored ? "" : `(템플릿 아님) ${src?.data.name ?? "빈 자리"}`}</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.data.model === "male" ? "남" : "여"}
              </option>
            ))}
          </select>
        </label>
        {src && <button
          onClick={() => {
            openInBuilder(stored ? stored.data : src.data);
            go("character");
          }}
        >
          캐릭터 빌더에서 열기
        </button>}
      </div>
      {characters.length === 0 && <p className="muted small">저장된 캐릭터 템플릿이 없습니다. 상단 "캐릭터"에서 만들고 저장하세요.</p>}
      {changed && (
        <p className="notice">
          원본 템플릿이 바뀌었어요. <button onClick={() => refresh(slot.id, stored!)}>반영</button>{" "}
          <button onClick={() => keep(slot.id, stored.updatedAt)}>그대로</button>
        </p>
      )}
      {src && src.data.references.length > 0 && <label className="check">
        <input type="checkbox" checked={slot.useReferences !== false} onChange={() => toggleReferences(slot.id)} />
        이 장면에서 레퍼런스 {src.data.references.length}장 적용
      </label>}
      <p className="muted small">레시피에는 템플릿의 복사본이 들어갑니다. 외형·체형은 여기서 잠겨 있고, 고치려면 빌더에서 고친 뒤 "반영"을 누르세요.</p>
      {block && (
        <div className="lines readonly">
          {block.lines.map((l, i) => (
            <span key={i} className={`line ${l.kind}`}>
              {l.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TextEditor({ slot }: { slot: Extract<Slot, { type: "text" }> }) {
  const setBubbles = useStudio((s) => s.setBubbles);
  const b = slot.bubbles;
  return (
    <div className="form">
      {b.map((x, i) => (
        <div key={i} className="row">
          <select value={x.speaker ?? ""} onChange={(e) => setBubbles(b.map((y, j) => (j === i ? { ...y, speaker: e.target.value ? (Number(e.target.value) as CharIndex) : undefined } : y)))}>
            <option value="">말하는 사람 없음</option>
            <option value="1">캐릭터 1</option>
            <option value="2">캐릭터 2</option>
          </select>
          <input value={x.text} placeholder="대사" onChange={(e) => setBubbles(b.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} />
          <select value={x.language} onChange={(e) => setBubbles(b.map((y, j) => (j === i ? { ...y, language: e.target.value as "english" | "japanese" } : y)))}>
            <option value="english">영어</option>
            <option value="japanese">일본어</option>
          </select>
          <input value={x.placement ?? ""} placeholder="위치 (at the top left)" onChange={(e) => setBubbles(b.map((y, j) => (j === i ? { ...y, placement: e.target.value } : y)))} />
          <button className="x" onClick={() => setBubbles(b.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button onClick={() => setBubbles([...b, { speaker: 1, text: "", language: "english" }])}>+ 말풍선</button>
      <p className="muted small">말풍선이 있으면 Quality Tags(`no text` 포함)는 이 요청에서만 꺼집니다.</p>
    </div>
  );
}

export function SlotEditor() {
  const slot = useStudio((s) => s.recipe.slots.find((x) => x.id === s.selectedSlotId));
  const active = useStudio((s) => s.activeChar);
  const recipeId = useStudio((s) => s.recipe.id);
  const sheet = useStudio((s) => s.recipe.sheetLayout);
  const use3d = useStudio((s) => !!s.recipe.scene3d);
  const setScene = useStudio((s) => s.setSceneSentences);
  if (!slot) return <div className="panel center muted">왼쪽에서 슬롯을 고르세요.</div>;
  return (
    <div className="panel editor">
      <h2 style={{ borderColor: slotColor(slot) }}>{slotTitle(slot)}</h2>
      {!slot.enabled && <p className="notice">이 슬롯은 꺼져 있어 조립에 들어가지 않습니다.</p>}
      {slot.type === "style" && <StyleEditor slot={slot} />}
      {slot.type === "character" && <CharacterEditor slot={slot} />}
      {slot.type === "scene" && (
        <>
          <label className="form">
            장면 문장 <span className="muted">(관계·배치처럼 태그로 안 되는 것만, 한 줄에 하나)</span>
            <textarea key={`${recipeId}:${slot.id}`} rows={2} defaultValue={slot.sentences.join("\n")} onBlur={(e) => setScene(e.target.value)} />
          </label>
          <SlotChips slotId={slot.id} />
          <SlotPicker slot={slot} />
        </>
      )}
      {slot.type === "composition" && (
        <>
          <SheetEditor />
          {sheet ? <p className="muted small">시트형에서는 각 칸의 좌표와 태그를 사용합니다.</p> : <>
            <Composition3D slot={slot} />
            <details open={!use3d}><summary>구도·자세 태그 직접 선택</summary>
              <SlotChips slotId={slot.id} roles />
              <p className="muted small">두 캐릭터가 있으면 자세·행위마다 넣을 곳을 고릅니다. "A → B"는 Base에 행위, A에 source#, B에 target#을 넣습니다.</p>
              <SlotPicker slot={slot} />
            </details>
          </>}
        </>
      )}
      {slot.type === "expression" && (
        <>
          <CharTabs />
          <SlotChips slotId={slot.id} />
          <SlotPicker slot={slot} />
        </>
      )}
      {slot.type === "outfit" && <><CharTabs /><OutfitEditor slot={slot} index={active} /></>}
      {slot.type === "text" && <TextEditor slot={slot} />}
    </div>
  );
}
