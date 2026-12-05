import { useState } from "react";
import { isPlaceholder, type CharacterTemplate, type ScenePlaceholder, type SceneTemplate } from "../../core/model";
import { isSourceSlot, makeSceneTemplate, prepareSceneTemplate } from "../../core/scenes";
import { useLibrary } from "../../store/library";
import { useStudio } from "../../store/studio";
import { Dialog } from "../common/Dialog";
import { slotTitle } from "./slotMeta";

export function TemplateDialog({ close }: { close: () => void }) {
  const recipe = useStudio((s) => s.recipe);
  const existing = useStudio((s) => s.templateDraft);
  const editTemplate = useStudio((s) => s.editTemplate);
  const save = useLibrary((s) => s.saveSceneTemplate);
  const [draft, setDraft] = useState<SceneTemplate>(() => existing ?? makeSceneTemplate(recipe));
  const [placeholders, setPlaceholders] = useState<ScenePlaceholder[]>(draft.placeholders);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title="장면 템플릿 저장" close={close}>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        void (async () => {
          const name = draft.name.trim();
          if (!name) throw new Error("템플릿 이름을 입력하세요.");
          const current = { ...recipe, settingsOverride: draft.recipe.settingsOverride };
          const template = prepareSceneTemplate({ ...draft, name, recipe: current }, current, placeholders);
          await save(template);
          if (existing) editTemplate(template);
          close();
        })().catch((e) => setError(String(e))).finally(() => setBusy(false));
      }}>
        <label>템플릿 이름
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required />
        </label>
        <label>설명
          <textarea rows={2} value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <div className="row">
          <label>표시 순서
            <input type="number" min={0} max={9999} value={draft.order} onChange={(e) => setDraft({ ...draft, order: e.target.valueAsNumber || 0 })} />
          </label>
          {(["width", "height"] as const).map((dimension) => <label key={dimension}>{dimension === "width" ? "가로" : "세로"}
            <input type="number" min={64} max={3072} step={64} placeholder="프리셋 따름"
              value={draft.recipe.settingsOverride?.[dimension] ?? ""} onChange={(e) => {
                const settingsOverride = { ...draft.recipe.settingsOverride };
                if (e.target.value) settingsOverride[dimension] = e.target.valueAsNumber;
                else delete settingsOverride[dimension];
                setDraft({ ...draft, recipe: { ...draft.recipe, settingsOverride } });
              }} />
          </label>)}
        </div>
        <fieldset>
          <legend>캐릭터·그림체 자리</legend>
          {recipe.slots.filter(isSourceSlot).map((slot) => {
            const p = placeholders.find((row) => row.key === slot.id);
            const update = (value?: ScenePlaceholder) => setPlaceholders([
              ...placeholders.filter((row) => row.key !== slot.id), ...(value ? [value] : []),
            ]);
            return <div className="template-slot" key={slot.id}>
              <label className="check"><input type="checkbox" checked={!!p} disabled={!slot.enabled || isPlaceholder(slot.source)}
                onChange={(e) => update(e.target.checked ? { key: slot.id, kind: slot.type } : undefined)} />
                {slotTitle(slot)} · {p ? "빈 자리" : "고정"}{slot.enabled ? "" : " (꺼짐)"}
              </label>
              {p && <div className="row">
                <label>빈 자리 안내
                  <input value={p.hint ?? ""} onChange={(e) => update({ ...p, hint: e.target.value })} />
                </label>
                {p.kind === "character" && <label>캐릭터 모델
                  <select value={p.model ?? ""} onChange={(e) => update({ ...p, model: (e.target.value || undefined) as CharacterTemplate["model"] | undefined })}>
                    <option value="">제한 없음</option>
                    <option value="female">여성</option>
                    <option value="male">남성</option>
                  </select>
                </label>}
              </div>}
            </div>;
          })}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>장면 템플릿 저장</button>
      </form>
    </Dialog>
  );
}
