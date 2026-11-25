// 가운데: 선택한 슬롯 편집 (명세 5.3). M1 임시 화면 — 캐릭터 빌더(M2)·3D(M5)가 들어오면 바뀐다.

import { SIZE_PRESETS } from "../../core/api/presets";
import { isPlaceholder, type CharIndex, type GenSettings, type Slot } from "../../core/model";
import { tagDb } from "../../data/loadTagDb";
import { useStudio } from "../../store/studio";
import { SLOT_CATEGORIES, slotColor, slotTitle } from "./slotMeta";
import { TagPicker } from "./TagPicker";

const COLORS = ["", "black", "white", "grey", "brown", "red", "pink", "orange", "yellow", "green", "blue", "aqua", "purple", "navy blue", "beige"];

function SelectedList({ slotId, char }: { slotId: string; char?: CharIndex }) {
  useStudio((s) => s.recipe);
  const list = useStudio((s) => s.selectedTagsOf)(slotId, char);
  const update = useStudio((s) => s.updateSelected);
  const remove = useStudio((s) => s.removeSelected);
  if (!list.length) return <p className="muted">아래에서 선택지를 누르면 여기에 쌓입니다.</p>;
  return (
    <div className="selected">
      {list.map((sel) => {
        const e = tagDb.lookup(sel.entryId);
        if (!e) return null;
        return (
          <div key={sel.entryId} className="sel">
            <span className="sel-name">{e.nameKo}</span>
            {e.colorable && (
              <select value={sel.color ?? ""} onChange={(ev) => update(slotId, e.id, { color: ev.target.value || undefined }, char)} title="색">
                {COLORS.map((c) => (
                  <option key={c} value={c}>
                    {c || "색 없음"}
                  </option>
                ))}
              </select>
            )}
            <input
              type="number"
              step={0.05}
              min={-3}
              max={3}
              placeholder="1"
              value={sel.weight ?? ""}
              title="가중치 (비우면 1)"
              onChange={(ev) => update(slotId, e.id, { weight: ev.target.value === "" ? undefined : Number(ev.target.value) }, char)}
            />
            <button className="x" onClick={() => remove(slotId, e.id, char)} title="빼기">
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

function CharTabs() {
  const recipe = useStudio((s) => s.recipe);
  const active = useStudio((s) => s.activeChar);
  const setActive = useStudio((s) => s.setActiveChar);
  const chars = recipe.slots.filter((s): s is Extract<Slot, { type: "character" }> => s.type === "character" && s.enabled);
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
  if (isPlaceholder(slot.source)) return <p>빈 자리입니다.</p>;
  const p = slot.source.data;
  const st = p.settings;
  const size = `${st.width}x${st.height}`;
  return (
    <div className="form">
      <label>
        그림체 문자열 <span className="muted">(작가·스타일 태그. 쓴 그대로 Base에 들어감)</span>
        <textarea rows={3} value={p.rawStyle ?? ""} onChange={(e) => updateStyle({ rawStyle: e.target.value })} placeholder="1.1::artist:ningen_mame::, 0.7::artist:karameru::" />
      </label>
      <label>
        그림체 UC
        <textarea rows={2} value={p.uc} onChange={(e) => updateStyle({ uc: e.target.value })} />
      </label>
      <div className="row">
        <label>
          크기
          <select
            value={size}
            onChange={(e) => {
              const [w, h] = e.target.value.split("x").map(Number);
              updateSettings({ width: w, height: h });
            }}
          >
            <optgroup label="보통 (Opus 무료 조건 안)">
              {SIZE_PRESETS.normal.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                </option>
              ))}
            </optgroup>
            <optgroup label="크게 (Anlas 발생)">
              {SIZE_PRESETS.large.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Steps
          <input type="number" min={1} max={50} value={st.steps} onChange={(e) => updateSettings({ steps: Number(e.target.value) })} />
        </label>
        <label>
          Guidance
          <input type="number" min={0} max={10} step={0.1} value={st.scale} onChange={(e) => updateSettings({ scale: Number(e.target.value) })} />
        </label>
        <label>
          Rescale
          <input type="number" min={0} max={1} step={0.02} value={st.cfgRescale} onChange={(e) => updateSettings({ cfgRescale: Number(e.target.value) })} />
        </label>
      </div>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={st.qualityTags} onChange={(e) => updateSettings({ qualityTags: e.target.checked })} /> Quality Tags
        </label>
        <label>
          UC 프리셋
          <select value={st.ucPreset} onChange={(e) => updateSettings({ ucPreset: e.target.value as GenSettings["ucPreset"] })}>
            <option value="none">없음</option>
            <option value="light">Light</option>
            <option value="heavy">Heavy</option>
            <option value="human">Human Focus</option>
          </select>
        </label>
        <label>
          형식
          <select value={st.imageFormat} onChange={(e) => updateSettings({ imageFormat: e.target.value as "png" | "webp" })}>
            <option value="png">PNG</option>
            <option value="webp">WebP (필드 미확인)</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function CharacterEditor({ slot }: { slot: Extract<Slot, { type: "character" }> }) {
  const update = useStudio((s) => s.updateCharacter);
  if (isPlaceholder(slot.source)) return <p>빈 자리입니다.</p>;
  const c = slot.source.data;
  return (
    <>
      <div className="form">
        <div className="row">
          <label>
            이름
            <input value={c.name} onChange={(e) => update(slot.index, { name: e.target.value })} />
          </label>
          <label>
            3D 모델
            <select value={c.model} onChange={(e) => update(slot.index, { model: e.target.value as "female" | "male" })}>
              <option value="female">여성 (girl)</option>
              <option value="male">남성 (boy)</option>
            </select>
          </label>
          <label>
            키
            <select value={c.body.height.step} onChange={(e) => update(slot.index, { heightStep: e.target.value as "short" | "normal" | "tall" })}>
              <option value="short">작음 ({c.model === "female" ? "petite" : "문장"})</option>
              <option value="normal">보통</option>
              <option value="tall">큼 ({c.model === "female" ? "tall female" : "tall"})</option>
            </select>
          </label>
        </div>
        <label>
          캐릭터 UC <span className="muted">(쉼표로 구분)</span>
          <input
            value={c.characterUC.join(", ")}
            onChange={(e) => update(slot.index, { characterUC: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })}
          />
        </label>
        <p className="muted small">임시 편집입니다. 단계별 캐릭터 빌더·템플릿 저장은 M2에서 들어옵니다.</p>
      </div>
      <SelectedList slotId={slot.id} />
      <TagPicker categories={SLOT_CATEGORIES.character!} />
    </>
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
            <textarea rows={2} defaultValue={slot.sentences.join("\n")} onBlur={(e) => setScene(e.target.value)} />
          </label>
          <SelectedList slotId={slot.id} />
          <TagPicker categories={SLOT_CATEGORIES.scene!} />
        </>
      )}
      {slot.type === "composition" && (
        <>
          <p className="muted small">3D 마네킹·카메라 판정은 M5에서 들어옵니다. 지금은 구도·자세 태그를 직접 고릅니다 (자세는 캐릭터 1에 붙음).</p>
          <SelectedList slotId={slot.id} />
          <TagPicker categories={SLOT_CATEGORIES.composition!} />
        </>
      )}
      {slot.type === "expression" && (
        <>
          <CharTabs />
          <SelectedList slotId={slot.id} />
          <TagPicker categories={SLOT_CATEGORIES.expression!} />
        </>
      )}
      {slot.type === "outfit" && <p className="muted">장면별 의상 덮어쓰기는 M3에서 들어옵니다. 지금은 캐릭터 슬롯의 기본 의상을 씁니다.</p>}
      {slot.type === "text" && <TextEditor slot={slot} />}
    </div>
  );
}
