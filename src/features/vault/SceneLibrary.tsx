import { useState } from "react";
import type { SceneTemplate } from "../../core/model";
import { defaultRecipe, fillSceneTemplate, makeSceneTemplate, snapshot, type SceneFills } from "../../core/scenes";
import { useLibrary } from "../../store/library";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";
import { Dialog } from "../common/Dialog";

function TemplateUse({ template, close }: { template: SceneTemplate; close: () => void }) {
  const characters = useLibrary((s) => s.characters);
  const styles = useLibrary((s) => s.styles);
  const openRecipe = useStudio((s) => s.openRecipe);
  const go = useNav((s) => s.go);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const fields = template.placeholders.map((p) => {
    const slot = template.recipe.slots.find((row) => row.id === p.key);
    const label = slot?.type === "character" ? `캐릭터 ${slot.index}` : "그림체";
    const choices = p.kind === "style" ? styles : characters.filter((c) => !p.model || p.model === c.data.model);
    return { ...p, label, choices, required: p.kind === "character" || !template.builtIn };
  });
  const missingRequired = fields.some((field) => field.required && !field.choices.some((row) => row.id === chosen[field.key]));

  return (
    <Dialog title={template.name} close={close}>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        try {
          const fills: SceneFills = { character: {}, style: {} };
          for (const p of template.placeholders) {
            if (p.kind === "character") {
              const row = characters.find((c) => c.id === chosen[p.key]);
              if (row) fills.character[p.key] = snapshot(row);
            } else {
              const row = styles.find((s) => s.id === chosen[p.key]);
              if (row) fills.style[p.key] = snapshot(row);
            }
          }
          openRecipe(fillSceneTemplate(template, fills));
          go("studio");
        } catch (e) {
          setError(String(e));
        }
      }}>
        {template.description && <p>{template.description}</p>}
        {fields.map(({ key, kind, label, hint, choices, required }) => (
          <label key={key}>{label}{hint ? ` · ${hint}` : ""}
            <select aria-label={label} value={chosen[key] ?? ""} onChange={(e) => setChosen({ ...chosen, [key]: e.target.value })} required={required}>
              <option value="">{required ? (choices.length ? "선택하세요" : "선택 가능한 항목 없음") : "기본 그림체로 시작"}</option>
              {choices.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
            {!required && <span className="muted small">프리셋 없이 시작하고 스튜디오에서 그림체를 바꿀 수 있습니다.</span>}
            {required && !choices.length && <span className="muted small">{kind === "style"
              ? "그림체 화면에서 프리셋을 저장한 뒤 선택하세요."
              : "캐릭터 빌더에서 이 자리에 맞는 캐릭터를 저장한 뒤 선택하세요."}</span>}
          </label>
        ))}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={missingRequired}>레시피 만들기</button>
      </form>
    </Dialog>
  );
}

export function SceneLibrary({ query }: { query: string }) {
  const recipes = useLibrary((s) => s.recipes);
  const templates = useLibrary((s) => s.sceneTemplates);
  const deleteRecipe = useLibrary((s) => s.deleteRecipe);
  const saveTemplate = useLibrary((s) => s.saveSceneTemplate);
  const deleteTemplate = useLibrary((s) => s.deleteSceneTemplate);
  const openRecipe = useStudio((s) => s.openRecipe);
  const editTemplate = useStudio((s) => s.editTemplate);
  const go = useNav((s) => s.go);
  const [showHidden, setShowHidden] = useState(false);
  const [active, setActive] = useState<SceneTemplate>();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ name: string; run: () => Promise<void> }>();
  const matches = (text: string) => text.toLocaleLowerCase().includes(query);
  const visibleRecipes = recipes.filter((r) => matches(r.name));
  const visibleTemplates = templates.filter((t) => (!t.hidden || showHidden) && matches(`${t.name} ${t.description ?? ""}`));

  function edit(template: SceneTemplate) {
    editTemplate(template);
    go("studio");
  }

  const run = (operation: () => Promise<void>) => {
    setError("");
    void operation().catch((e) => setError(String(e)));
  };
  return (
    <>
      <section className="vault-section">
        <h2>씬 레시피 {visibleRecipes.length}</h2>
        <div className="cards">
          {visibleRecipes.map((r) => <article className="card" key={r.id}>
            <strong>{r.name}</strong>
            <small>{new Date(r.updatedAt).toLocaleString()}</small>
            <div className="row">
              <button onClick={() => { openRecipe(r.data); go("studio"); }}>열기</button>
              <button onClick={() => { openRecipe({ ...r.data, id: `recipe_${crypto.randomUUID()}`, name: `${r.name} 복사본` }); go("studio"); }}>복제</button>
              <button onClick={() => setConfirm({ name: r.name, run: () => deleteRecipe(r.id) })}>삭제</button>
            </div>
          </article>)}
        </div>
        {visibleRecipes.length === 0 && <p className="muted small">표시할 씬 레시피가 없습니다.</p>}
      </section>
      <section className="vault-section">
        <header className="row">
          <h2>장면 템플릿 {visibleTemplates.length}</h2>
          <button onClick={() => edit(makeSceneTemplate(defaultRecipe()))}>새 템플릿</button>
          <label className="check"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />숨긴 기본 템플릿</label>
        </header>
        <div className="cards">
          {visibleTemplates.map((t) => <article className="card" key={t.id}>
            <strong>{t.name}</strong>
            {t.description && <span className="small muted">{t.description}</span>}
            <div className="row">
              <button onClick={() => setActive(t)}>사용</button>
              {!t.builtIn && <button onClick={() => edit(t)}>편집</button>}
              <button onClick={() => {
                const copy = makeSceneTemplate(t.recipe);
                edit({ ...t, ...copy, name: `${t.name} 복사본`, placeholders: structuredClone(t.placeholders) });
              }}>복제해서 편집</button>
              {t.builtIn
                ? <button onClick={() => run(() => saveTemplate({ ...t, hidden: !t.hidden }))}>{t.hidden ? "다시 표시" : "숨기기"}</button>
                : <button onClick={() => setConfirm({ name: t.name, run: () => deleteTemplate(t.id) })}>삭제</button>}
            </div>
          </article>)}
        </div>
        {visibleTemplates.length === 0 && <p className="muted small">표시할 장면 템플릿이 없습니다.</p>}
        {active && <TemplateUse template={active} close={() => setActive(undefined)} />}
        {confirm && <Dialog title="저장 항목 삭제" close={() => setConfirm(undefined)}>
          <p>‘{confirm.name}’을(를) 삭제할까요?</p>
          <button onClick={() => { setConfirm(undefined); run(confirm.run); }}>삭제 확인</button>
        </Dialog>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </>
  );
}
