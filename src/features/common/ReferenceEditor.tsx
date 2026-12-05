import { useEffect, useRef, useState } from "react";
import { effectiveSameOutfit, MAX_REFERENCES, REFERENCE_KINDS } from "../../core/api/references";
import type { CharacterReference, ReferenceKind } from "../../core/model";
import { importReference, referencePreview } from "../../lib/references";

export function ReferencePreview({ asset, alt }: { asset: string; alt: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let current = "";
    setUrl("");
    setError(false);
    void referencePreview(asset).then((path) => {
      current = path;
      if (active) setUrl(path);
      else if (path.startsWith("blob:")) URL.revokeObjectURL(path);
    }).catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      if (current.startsWith("blob:")) URL.revokeObjectURL(current);
    };
  }, [asset]);
  if (error) return <span className="error small">이미지를 찾을 수 없습니다.</span>;
  return url ? <img className="reference-thumb" src={url} alt={alt} onError={() => setError(true)} /> : null;
}

export function ReferenceEditor({
  value, onChange, mode,
}: {
  value: CharacterReference[];
  onChange: (next: CharacterReference[]) => void;
  mode: "character" | "style" | "outfit";
}) {
  const [kind, setKind] = useState<ReferenceKind>(mode === "outfit" ? "costume" : mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  const importing = useRef(false);
  const current = useRef(value);
  current.current = value;
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function add(files: File[]) {
    if (!files.length || importing.current) return;
    importing.current = true;
    setBusy(true);
    setError("");
    const refs: CharacterReference[] = [];
    const problems: string[] = [];
    try {
      for (const file of files.slice(0, MAX_REFERENCES - current.current.length)) {
        try {
          const imagePath = await importReference(file);
          refs.push({ imagePath, kind, strength: 1 });
        } catch (e) {
          problems.push(`${file.name}: ${e}`);
        }
      }
      if (active.current) {
        if (refs.length) onChange([...current.current, ...refs].slice(0, MAX_REFERENCES));
        if (files.length > MAX_REFERENCES - value.length) problems.push(`최대 ${MAX_REFERENCES}장까지 추가할 수 있습니다.`);
        setError(problems.join(" · "));
      }
    } finally {
      importing.current = false;
      if (active.current) setBusy(false);
    }
  }

  function edit(index: number, patch: Partial<CharacterReference>) {
    onChange(value.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  return (
    <div className="form">
      <div className="row">
        {mode === "character" && <label>추가할 종류
          <select value={kind} disabled={busy} onChange={(e) => setKind(e.target.value as ReferenceKind)}>
            {Object.entries(REFERENCE_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>}
        <label className="button">{mode === "outfit" ? "장면 의상 이미지 선택" : "레퍼런스 이미지 추가"}
          <input hidden type="file" accept="image/png,image/webp,image/jpeg" multiple disabled={busy || value.length >= MAX_REFERENCES}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void add(files);
            }} />
        </label>
      </div>
      {mode === "outfit" && <div className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault();
        void add(Array.from(e.dataTransfer.files));
      }}>이 캐릭터의 장면 의상 이미지를 여기에 끌어다 놓으세요.</div>}
      {busy && <p role="status" className="small">이미지 맞추는 중…</p>}
      {error && <p role="alert" className="error small">{error}</p>}
      <div className="reference-grid">
        {value.map((ref, i) => {
          const same = effectiveSameOutfit(ref.kind, ref.preferSameOutfit);
          return (
            <article className="card" key={`${ref.imagePath}:${i}`}>
              <ReferencePreview key={ref.imagePath} asset={ref.imagePath} alt={ref.isSheet ? "캐릭터 레퍼런스 시트" : `${REFERENCE_KINDS[ref.kind]} 레퍼런스`} />
              {ref.isSheet && <strong>캐릭터 레퍼런스 시트</strong>}
              {mode === "character" && <label>종류
                <select value={ref.kind} disabled={busy} onChange={(e) => edit(i, { kind: e.target.value as ReferenceKind, preferSameOutfit: undefined })}>
                  {Object.entries(REFERENCE_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>}
              <label>강도 <output>{ref.strength.toFixed(1)}</output>
                <input type="range" min={0} max={5} step={0.1} value={ref.strength} disabled={busy} onChange={(e) => edit(i, { strength: e.target.valueAsNumber })} />
              </label>
              {same !== undefined && <label className="check">
                <input type="checkbox" checked={same} disabled={busy} onChange={(e) => edit(i, { preferSameOutfit: e.target.checked })} />
                같은 의상 선호
              </label>}
              <button disabled={busy} onClick={() => onChange(value.filter((_, index) => index !== i))}>레퍼런스 제거</button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
