// 캐릭터 빌더 (명세 5.1, 시안 6.2): 단계(왼쪽) · 현재 단계 편집(가운데) · 템플릿 미리보기(오른쪽)

import { useMemo, useState } from "react";
import { assemble } from "../../core/assemble";
import { BREAST_LABELS, BREAST_STEPS, breastTag, presetsFor, type BodyPreset } from "../../core/body";
import { heightScale } from "../../core/geometry/scene";
import { hairColor, eyeColor } from "../../core/color";
import { RECIPE_SCHEMA_VERSION, type CharacterTemplate, type SelectedTag } from "../../core/model";
import { tagDb } from "../../data/loadTagDb";
import { inApp } from "../../lib/backend";
import { paletteColorOptions, STEPS, useCharacter, type BuilderStep } from "../../store/character";
import { useLibrary } from "../../store/library";
import { useStudio } from "../../store/studio";
import { CharacterReferences } from "./CharacterReferences";
import { SelectedChips } from "../common/SelectedChips";
import { TagPicker } from "../common/TagPicker";



function stepDone(t: CharacterTemplate, step: BuilderStep): boolean {
  switch (step) {
    case 1:
      return t.appearance.length > 0;
    case 2:
      return !!t.body.preset || t.body.tags.length > 0;
    case 3:
      return Object.values(t.baseOutfit.parts).some((p) => (p?.length ?? 0) > 0) || t.baseOutfit.wearState.length > 0;
    case 4:
      return t.references.length > 0;
    case 5:
      return t.characterUC.length > 0;
    case 6:
      return !!(t.notes.personality || t.notes.speech);
  }
}

function Silhouette({ s, on }: { s: BodyPreset["silhouette"]; on: boolean }) {
  const cx = 30;
  const w = (k: number) => 22 * k;
  const path = `M ${cx - w(s.shoulder)} 26 L ${cx + w(s.shoulder)} 26 L ${cx + w(s.waist)} 52 L ${cx + w(s.hip)} 66 L ${cx + w(s.hip) * 0.55} 96 L ${cx - w(s.hip) * 0.55} 96 L ${cx - w(s.hip)} 66 L ${cx - w(s.waist)} 52 Z`;
  return (
    <svg viewBox="0 0 60 100" width="48" height="80" aria-hidden>
      <circle cx={cx} cy={13} r={9} fill={on ? "var(--accent)" : "var(--muted)"} />
      <path d={path} fill={on ? "var(--accent)" : "var(--muted)"} opacity={0.85} />
    </svg>
  );
}

function ColorRow(props: { label: string; hex?: string; onChange: (hex: string | undefined) => void; preview?: string }) {
  const valid = !!props.hex && /^#?[0-9a-f]{6}$/i.test(props.hex);
  return (
    <div className="row color-row">
      <label>
        {props.label}
        <span className="row">
          <input type="color" value={valid ? (props.hex!.startsWith("#") ? props.hex! : `#${props.hex}`) : "#000000"} onChange={(e) => props.onChange(e.target.value)} />
          <input value={props.hex ?? ""} placeholder="#760C0C" onChange={(e) => props.onChange(e.target.value.trim() || undefined)} style={{ width: 110 }} />
          {props.hex && (
            <button className="x" onClick={() => props.onChange(undefined)} title="HEX 지우기">
              ×
            </button>
          )}
        </span>
      </label>
      {props.preview && <span className="muted small color-preview">{props.preview}</span>}
    </div>
  );
}

function AppearanceStep() {
  const d = useCharacter((s) => s.draft);
  const setHair = useCharacter((s) => s.setHair);
  const setEyes = useCharacter((s) => s.setEyes);
  const toggle = useCharacter((s) => s.toggleTag);
  const isSel = useCharacter((s) => s.isSelected);
  const change = useCharacter((s) => s.changeSelected);
  const remove = useCharacter((s) => s.removeSelected);
  const update = useCharacter((s) => s.update);
  const pronoun = d.model === "male" ? "His" : "Her";
  const hair = d.colors?.hair;
  const hairPreview = hair && hairColor(hair, pronoun);
  const eyePreview = d.colors?.eyes && eyeColor(d.colors.eyes.hex, pronoun);
  const fmt = (r: { tags: string[]; sentences: string[] } | null | undefined) => (r ? [r.tags.join(", "), ...r.sentences].join(" · ") : undefined);
  return (
    <>
      <section className="form">
        <h3>색 (HEX → 태그 + 보충 문장)</h3>
        <ColorRow label="머리색" hex={hair?.hex} onChange={(hex) => setHair(hex ? { ...hair, hex } : undefined)} preview={fmt(hairPreview)} />
        {hair && (
          <div className="row">
            <label>
              두 번째 색
              <select
                value={hair.second?.mode ?? ""}
                onChange={(e) => {
                  const mode = e.target.value as "gradient" | "streaked" | "inner" | "";
                  setHair({ hex: hair.hex, ...(mode ? { second: { hex: hair.second?.hex ?? "#2e6fdc", mode } } : {}) });
                }}
              >
                <option value="">없음 (단색)</option>
                <option value="gradient">그라데이션</option>
                <option value="streaked">브릿지</option>
                <option value="inner">이너컬러</option>
              </select>
            </label>
            {hair.second && <ColorRow label="두 번째 색 HEX" hex={hair.second.hex} onChange={(hex) => hex && setHair({ hex: hair.hex, second: { mode: hair.second!.mode, hex } })} />}
          </div>
        )}
        <ColorRow label="눈 색" hex={d.colors?.eyes?.hex} onChange={setEyes} preview={fmt(eyePreview)} />
        <p className="muted small">아래에서 머리색·눈 색 칩을 직접 고르면 HEX 입력은 지워집니다.</p>
      </section>
      <section className="form">
        <label>
          외형 보충 문장 <span className="muted">(태그로 안 되는 것만, 한 줄에 하나)</span>
          <textarea
            rows={2}
            value={d.appearanceSentences.join("\n")}
            onChange={(e) => update((t) => void (t.appearanceSentences = e.target.value.split("\n")))}
            onBlur={() => update((t) => void (t.appearanceSentences = t.appearanceSentences.map((x) => x.trim()).filter(Boolean)))}
          />
        </label>
      </section>
      <SelectedChips list={d.appearance} onChange={change} onRemove={remove} />
      <TagPicker categories={["appearance"]} isSelected={isSel} onToggle={toggle} />
    </>
  );
}

function BodyStep() {
  const d = useCharacter((s) => s.draft);
  const applyPreset = useCharacter((s) => s.applyPreset);
  const update = useCharacter((s) => s.update);
  const toggle = useCharacter((s) => s.toggleTag);
  const isSel = useCharacter((s) => s.isSelected);
  const change = useCharacter((s) => s.changeSelected);
  const remove = useCharacter((s) => s.removeSelected);
  const b = breastTag(d);
  const fineRange = 0.04;
  return (
    <>
      <section>
        <h3>프리셋</h3>
        <div className="preset-cards">
          {presetsFor(d.model).map((p) => (
            <button key={p.id} className={`preset-card ${d.body.preset === p.id ? "on" : ""}`} onClick={() => applyPreset(p.id)}>
              <Silhouette s={p.silhouette} on={d.body.preset === p.id} />
              <span>{p.nameKo}</span>
              <small className="muted">{[...(p.tags[d.model] ?? []), p.height === "short" ? (d.model === "female" ? "petite" : "") : ""].filter(Boolean).join(", ") || "태그 없음"}</small>
            </button>
          ))}
        </div>
      </section>
      <section className="form">
        {d.model === "female" && (
          <>
            <label className="check">
              <input type="checkbox" checked={!!b} onChange={(e) => {
                const enabled = e.target.checked;
                update((t) => { if (enabled) t.body.sliders.breasts = 2; else delete t.body.sliders.breasts; });
              }} />
              가슴 단계 지정
            </label>
            {b && <label>
              가슴 · {BREAST_LABELS[BREAST_STEPS.indexOf(b.tag)]} → <code>{b.weight ? `${b.weight}::${b.tag}::` : b.tag}</code>
              <input type="range" min={0} max={5} step={0.1} value={d.body.sliders.breasts} onChange={(e) => update((t) => void (t.body.sliders.breasts = Number(e.target.value)))} />
            </label>}
          </>
        )}
        <div className="row">
          <label>
            키 단계 <span className="muted">(태그가 3D 배율을 정함)</span>
            <select value={d.body.height.step} onChange={(e) => update((t) => void (t.body.height = { step: e.target.value as "short" | "normal" | "tall", fine: 0 }))}>
              <option value="short">작음 · {d.model === "female" ? "petite" : "문장: He is short for a man."}</option>
              <option value="normal">보통 · 태그 없음</option>
              <option value="tall">큼 · {d.model === "female" ? "tall female" : "tall"}</option>
            </select>
          </label>
          <label>
            3D 미세 조정 (배율 {heightScale(d)}) <span className="muted">— 그림에는 영향 없음</span>
            <input type="range" min={-fineRange} max={fineRange} step={0.01} value={d.body.height.fine} onChange={(e) => update((t) => void (t.body.height.fine = Number(e.target.value)))} />
          </label>
        </div>
      </section>
      <SelectedChips list={d.body.tags} onChange={change} onRemove={remove} empty="프리셋이나 아래 칩으로 체형 태그를 고르세요." />
      <TagPicker categories={["body"]} isSelected={isSel} onToggle={toggle} hideSubcategories={["가슴"]} />
    </>
  );
}

function OutfitStep() {
  const d = useCharacter((s) => s.draft);
  const update = useCharacter((s) => s.update);
  const toggle = useCharacter((s) => s.toggleTag);
  const isSel = useCharacter((s) => s.isSelected);
  const change = useCharacter((s) => s.changeSelected);
  const remove = useCharacter((s) => s.removeSelected);
  const saveSet = useCharacter((s) => s.saveOutfitSet);
  const loadSet = useCharacter((s) => s.loadOutfitSet);
  const removeSet = useCharacter((s) => s.removeOutfitSet);
  const [setName, setSetName] = useState("");
  const list: SelectedTag[] = [...(Object.values(d.baseOutfit.parts).flat() as SelectedTag[]), ...d.baseOutfit.wearState];
  return (
    <>
      <section className="form">
        <h3>팔레트</h3>
        <div className="palette">
          {d.palette.map((p, i) => (
            <div key={i} className="swatch-edit">
              <input type="color" value={p.hex} onChange={(e) => update((t) => void (t.palette[i].hex = e.target.value))} />
              <input value={p.name} placeholder="이름" onChange={(e) => update((t) => void (t.palette[i].name = e.target.value))} />
              <button className="x" onClick={() => update((t) => void t.palette.splice(i, 1))}>
                ×
              </button>
            </div>
          ))}
          {d.palette.length < 6 && <button onClick={() => update((t) => void t.palette.push({ name: "", hex: "#1c3d8f" }))}>+ 색</button>}
        </div>
        <p className="muted small">팔레트 색은 가장 가까운 기본 색 이름으로 바뀌어 아이템 앞에 붙습니다 (예: 남색 → blue skirt).</p>
      </section>
      <section className="form">
        <h3>착장 세트</h3>
        <div className="row">
          <input value={setName} placeholder="세트 이름 (교복, 사복 …)" onChange={(e) => setSetName(e.target.value)} />
          <button onClick={() => (saveSet(setName), setSetName(""))}>지금 의상을 세트로 저장</button>
        </div>
        {d.outfitSets.length > 0 && (
          <div className="row">
            {d.outfitSets.map((s) => (
              <span key={s.name} className="sel">
                <button className="link" onClick={() => loadSet(s.name)} title="이 세트를 기본 의상으로 불러오기">
                  {s.name}
                </button>
                <button className="x" onClick={() => removeSet(s.name)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </section>
      <SelectedChips list={list} onChange={change} onRemove={remove} paletteColors={paletteColorOptions(d)} empty="아래에서 기본 의상을 고르세요." />
      <TagPicker categories={["outfit"]} isSelected={isSel} onToggle={toggle} />
    </>
  );
}

function Preview() {
  const d = useCharacter((s) => s.draft);
  const dirty = useCharacter((s) => s.dirty);
  const message = useCharacter((s) => s.message);
  const save = useCharacter((s) => s.save);
  const duplicate = useCharacter((s) => s.duplicate);
  const update = useCharacter((s) => s.update);
  const setModel = useCharacter((s) => s.setModel);
  const addToStudio = useStudio((s) => s.setCharacterFromTemplate);
  const library = useLibrary((s) => s.characters);
  const stored = library.find((c) => c.id === d.id);
  const [added, setAdded] = useState<string | null>(null);

  const prompt = useMemo(() => {
    const res = assemble(
      {
        schemaVersion: RECIPE_SCHEMA_VERSION,
        id: "preview",
        name: "미리보기",
        slots: [{ id: "c", type: "character", index: 1, enabled: true, locked: false, source: { sourceId: d.id, sourceUpdatedAt: "", data: d } }],
      },
      tagDb.lookup,
    );
    return res.request.characters[0];
  }, [d]);

  return (
    <div className="panel result builder-preview">
      <div className="form">
        <label>
          이름
          <input value={d.name} onChange={(e) => update((t) => void (t.name = e.target.value))} />
        </label>
        <div className="row">
          <label>
            3D 모델
            <select value={d.model} onChange={(e) => setModel(e.target.value as "female" | "male")}>
              <option value="female">여성 (girl)</option>
              <option value="male">남성 (boy)</option>
            </select>
          </label>
          <label>
            키 배율
            <input value={heightScale(d).toFixed(2)} readOnly />
          </label>
        </div>
        {d.palette.length > 0 && (
          <div className="palette-view">
            {d.palette.map((p, i) => (
              <span key={i} className="swatch big" style={{ background: p.hex }} title={`${p.name} ${p.hex}`} />
            ))}
          </div>
        )}
      </div>
      <section className="block">
        <h3>캐릭터 프롬프트</h3>
        <pre className="prompt-pre">{prompt?.prompt || "—"}</pre>
        <h3>캐릭터 UC</h3>
        <pre className="prompt-pre">{prompt?.uc || "—"}</pre>
        <p className="muted small">레퍼런스: {d.references.length ? `${d.references.length}장` : "없음"}</p>
      </section>
      <div className="actions wrap">
        <button className="primary" onClick={() => void save()}>
          {stored ? "템플릿 저장" : "새 템플릿으로 저장"}
        </button>
        <button onClick={duplicate}>복제</button>
        <button
          disabled={!stored || dirty}
          title={!stored || dirty ? "먼저 저장하세요" : "레시피에는 복사본이 들어갑니다"}
          onClick={() => {
            if (!stored) return;
            addToStudio(1, stored);
            setAdded("캐릭터 1 자리에 넣었습니다");
          }}
        >
          스튜디오 캐릭터 1로
        </button>
        <button
          disabled={!stored || dirty}
          onClick={() => {
            if (!stored) return;
            addToStudio(2, stored);
            setAdded("캐릭터 2 자리에 넣었습니다");
          }}
        >
          캐릭터 2로
        </button>
      </div>
      {dirty && <p className="muted small">저장하지 않은 변경이 있습니다.</p>}
      {message && <p className="small">{message}</p>}
      {added && <p className="small">{added}</p>}
      {!inApp && <p className="muted small">브라우저 미리보기에서는 이 브라우저(localStorage)에만 저장됩니다.</p>}
    </div>
  );
}

export function CharacterBuilder() {
  const step = useCharacter((s) => s.step);
  const setStep = useCharacter((s) => s.setStep);
  const d = useCharacter((s) => s.draft);
  const open = useCharacter((s) => s.open);
  const newDraft = useCharacter((s) => s.newDraft);
  const update = useCharacter((s) => s.update);
  const lib = useLibrary();
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="studio builder">
      <div className="panel slots">
        <div className="recipe-head">
          <h2>캐릭터</h2>
          <span className="row">
            <button onClick={() => newDraft("female")}>+ 여</button>
            <button onClick={() => newDraft("male")}>+ 남</button>
          </span>
        </div>
        <ul>
          {STEPS.map((s) => (
            <li key={s.step} className={s.step === step ? "on" : ""}>
              <button className="slot-name" onClick={() => setStep(s.step)}>
                {s.step} {s.label} {stepDone(d, s.step) && <span className="done">✓</span>}
              </button>
            </li>
          ))}
        </ul>
        <h3 className="small muted">저장된 템플릿 {lib.characters.length}</h3>
        <ul>
          {lib.characters.map((c) => (
            <li key={c.id} className={c.id === d.id ? "on" : ""}>
              <button className="slot-name" onClick={() => open(c.data)}>
                {c.name}
                <span className="muted small"> {c.data.model === "male" ? "남" : "여"}</span>
              </button>
            </li>
          ))}
        </ul>
        {lib.characters.some((c) => c.id === d.id) &&
          (confirmDelete ? (
            <p className="small">
              "{d.name}" 템플릿을 지울까요? 이미 만든 레시피·기록에는 복사본이 있어 그대로 남습니다.{" "}
              <button
                onClick={() => {
                  void lib.deleteCharacter(d.id).then(() => newDraft(d.model));
                  setConfirmDelete(false);
                }}
              >
                지우기
              </button>{" "}
              <button onClick={() => setConfirmDelete(false)}>취소</button>
            </p>
          ) : (
            <button className="small" onClick={() => setConfirmDelete(true)}>
              이 템플릿 삭제
            </button>
          ))}
        {lib.error && <p className="error small">{lib.error}</p>}
      </div>

      <div className="panel editor">
        <h2>
          {step} {STEPS[step - 1].label}
        </h2>
        {step === 1 && <AppearanceStep />}
        {step === 2 && <BodyStep />}
        {step === 3 && <OutfitStep />}
        {step === 4 && <CharacterReferences key={d.id} />}
        {step === 5 && (
          <div className="form">
            <label>
              캐릭터 UC <span className="muted">(이 캐릭터에 절대 나오면 안 되는 것, 쉼표로 구분)</span>
              <textarea
                rows={3}
                value={d.characterUC.join(", ")}
                onChange={(e) => update((t) => void (t.characterUC = e.target.value.split(",").map((x) => x.trim()).filter(Boolean)))}
              />
            </label>
            <p className="muted small">섞임 완화용 자동 UC는 스튜디오에서 장면별로 계산합니다. 이곳에 입력한 캐릭터 UC는 템플릿에 저장됩니다.</p>
          </div>
        )}
        {step === 6 && (
          <div className="form">
            <label>
              성격
              <textarea rows={3} value={d.notes.personality ?? ""} onChange={(e) => update((t) => void (t.notes.personality = e.target.value))} />
            </label>
            <label>
              말투
              <textarea rows={3} value={d.notes.speech ?? ""} onChange={(e) => update((t) => void (t.notes.speech = e.target.value))} />
            </label>
            <p className="muted small">메모는 프롬프트에 들어가지 않습니다.</p>
          </div>
        )}
      </div>

      <Preview />
    </div>
  );
}
