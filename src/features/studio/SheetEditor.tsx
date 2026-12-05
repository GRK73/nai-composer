import { useStudio } from "../../store/studio";
import { MAX_SHEET_BOXES, turnaroundLayout } from "../../core/sheets";
import { slotTitle } from "./slotMeta";

export function SheetEditor() {
  const recipe = useStudio((s) => s.recipe);
  const setSheet = useStudio((s) => s.setSheetLayout);
  const setReferences = useStudio((s) => s.setSheetReferences);
  const layout = recipe.sheetLayout;
  const chars = recipe.slots.filter((slot) => slot.type === "character" && slot.enabled);

  return (
    <div className="form sheet-editor">
      <label className="check"><input type="checkbox" checked={!!layout} disabled={!layout && !chars.length}
        onChange={(e) => {
          const char = chars[0];
          setSheet(e.target.checked && char?.type === "character" ? turnaroundLayout(char.index) : undefined);
        }} />시트형 배치</label>
      {layout && <>
        <label className="check"><input type="checkbox" checked={!recipe.suppressReferences}
          onChange={(e) => setReferences(e.target.checked)} />기존 레퍼런스 적용</label>
        <label>반복할 캐릭터
          <select value={layout.character} onChange={(e) => setSheet({ ...layout, character: e.target.value === "2" ? 2 : 1 })}>
            {!chars.some((slot) => slot.type === "character" && slot.index === layout.character) && <option value={layout.character}>꺼진 캐릭터 {layout.character}</option>}
            {chars.map((slot) => <option key={slot.id} value={slot.type === "character" ? slot.index : ""}>{slotTitle(slot)}</option>)}
          </select>
        </label>
        <div className="sheet-map" aria-label="시트 배치 미리보기">
          {layout.boxes.map((box, index) =>
            <span key={index} style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%` }}>{index + 1}</span>,
          )}
        </div>
        {layout.boxes.map((box, index) => {
          const setBox = (patch: Partial<typeof box>) =>
            setSheet({ ...layout, boxes: layout.boxes.map((row, i) => i === index ? { ...row, ...patch } : row) });
          return <fieldset key={index}>
            <legend>칸 {index + 1}</legend>
            <div className="row">
              {(["x", "y"] as const).map((axis) => <label key={axis}>{axis.toUpperCase()} 위치
                <input type="range" min={0} max={1} step={0.01} value={box[axis]} onChange={(e) => setBox({ [axis]: e.target.valueAsNumber })} />
                <output>{box[axis].toFixed(2)}</output>
              </label>)}
            </div>
            <label>칸 태그
              <input key={box.addTags.join(",")} defaultValue={box.addTags.join(", ")} placeholder="from side, smile"
                onBlur={(e) => setBox({ addTags: e.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) })} />
            </label>
            <label>칸 문장
              <input value={box.sentence ?? ""} onChange={(e) => setBox({ sentence: e.target.value })} />
            </label>
            <button disabled={layout.boxes.length <= 1} onClick={() => setSheet({ ...layout, boxes: layout.boxes.filter((_, i) => i !== index) })}>칸 제거</button>
          </fieldset>;
        })}
        <button disabled={layout.boxes.length >= MAX_SHEET_BOXES} onClick={() => setSheet({ ...layout, boxes: [...layout.boxes, { x: 0.5, y: 0.5, addTags: [] }] })}>시트 칸 추가</button>
      </>}
    </div>
  );
}
