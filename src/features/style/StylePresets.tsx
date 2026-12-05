// 그림체 프리셋 관리 (명세 5.2): 목록 · 편집 · 가져오기(NAI PNG/WebP 메타데이터, 그림체 txt) · 시험 1장

import { useRef, useState } from "react";
import { MAX_REFERENCES, REFERENCE_KINDS } from "../../core/api/references";
import { inApp } from "../../lib/backend";
import { importReference } from "../../lib/references";
import { DEFAULT_SETTINGS, type StylePreset } from "../../core/model";
import { parseStyleTxt, presetFromMeta, presetFromTxt } from "../../core/styleImport";
import { readImageMeta, thumbnailDataUrl } from "../../lib/imageMetadata";
import { newId } from "../../lib/repo";
import { useLibrary } from "../../store/library";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";
import { StyleForm } from "./StyleForm";

function blankPreset(): StylePreset {
  return { id: newId("style"), name: "새 그림체", tags: [], rawStyle: "", uc: "", styleRefs: [], settings: { ...DEFAULT_SETTINGS }, sampleImages: [] };
}

export function StylePresets({ query = "" }: { query?: string }) {
  const styles = useLibrary((s) => s.styles);
  const saveStyle = useLibrary((s) => s.saveStyle);
  const deleteStyle = useLibrary((s) => s.deleteStyle);
  const setStyleFromPreset = useStudio((s) => s.setStyleFromPreset);
  const go = useNav((s) => s.go);
  const generateTest = useStudio((s) => s.generateStyleTest);
  const submitting = useStudio((s) => s.submitting);
  const queue = useStudio((s) => s.queue);
  const hasToken = useStudio((s) => s.hasToken);
  const [draft, setDraft] = useState<StylePreset | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [importImage, setImportImage] = useState<{ id: string; file: File }>();
  const [loadingReference, setLoadingReference] = useState(false);
  const activeDraft = useRef(draft);
  activeDraft.current = draft;

  const edit = (patch: Partial<StylePreset>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
    setMsg(null);
  };
  const stored = draft && styles.find((s) => s.id === draft.id);
  const visible = styles.filter((s) => s.name.toLocaleLowerCase().includes(query));

  const importFiles = async (files: FileList | File[]) => {
    setImportNote(null);
    for (const file of Array.from(files)) {
      try {
        const base = file.name.replace(/\.[^.]+$/, "");
        if (/\.txt$/i.test(file.name) || file.type === "text/plain") {
          const parsed = parseStyleTxt(await file.text());
          setDraft(presetFromTxt(parsed, newId("style"), base));
          setImportImage(undefined);
          setImportNote(parsed.unparsed.length ? `해석하지 못한 설정 줄: ${parsed.unparsed.join(" / ")}` : "txt에서 그림체·UC·설정을 가져왔습니다.");
        } else {
          const meta = await readImageMeta(file);
          const p = presetFromMeta(meta, newId("style"), base);
          p.sampleImages = [await thumbnailDataUrl(file)];
          setDraft(p);
          setImportImage({ id: p.id, file });
          setImportNote(
            `메타데이터를 가져왔습니다${meta.seed !== undefined ? ` (시드 ${meta.seed})` : ""}. 그림체 문자열에는 Base Prompt 전체가 들어 있으니 인원수·장면처럼 그림체가 아닌 부분은 지우세요.` +
              (meta.characters.length ? ` 캐릭터 프롬프트 ${meta.characters.length}개는 가져오지 않았습니다.` : "") +
              (meta.referenceCaptions?.length ? ` 기록된 레퍼런스 종류: ${meta.referenceCaptions.map((ref) => REFERENCE_KINDS[ref.kind]).join(", ")}.` : ""),
          );
        }
        setDirty(true);
        setMsg(null);
      } catch (e) {
        setImportNote(`가져오기 실패 (${file.name}): ${e instanceof Error ? e.message : e}`);
      }
    }
  };

  return (
    <section className="vault-section">
      <header className="row">
        <h2>그림체 프리셋 {styles.length}</h2>
        <button onClick={() => (setDraft(blankPreset()), setDirty(true), setImportNote(null))}>+ 새 프리셋</button>
        <label className="button">
          가져오기 (PNG·WebP·txt)
          <input type="file" accept=".png,.webp,.txt,image/png,image/webp,text/plain" hidden onChange={(e) => e.target.files && void importFiles(e.target.files)} />
        </label>
      </header>
      <div
        className={`dropzone ${dragOver ? "over" : ""}`}
        onDragOver={(e) => (e.preventDefault(), setDragOver(true))}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void importFiles(e.dataTransfer.files);
        }}
      >
        NovelAI 이미지(PNG·WebP)나 그림체 txt를 여기에 끌어다 놓으면 새 프리셋 초안이 만들어집니다.
      </div>
      {importNote && <p className="notice small">{importNote}</p>}
      <div className="vault-grid">
        <ul className="vault-list">
          {visible.map((s) => (
            <li key={s.id} className={draft?.id === s.id ? "on" : ""}>
              <button className="slot-name" onClick={() => (setDraft(structuredClone(s.data)), setDirty(false), setMsg(null), setImportNote(null))}>
                {s.data.sampleImages[0] && <img src={s.data.sampleImages[0]} alt="" className="thumb" />}
                {s.name}
                {s.data.sourceModel && <span className="muted small"> · {s.data.sourceModel}</span>}
              </button>
            </li>
          ))}
          {visible.length === 0 && <li className="muted small">표시할 프리셋이 없습니다.</li>}
        </ul>
        {draft ? (
          <div className="vault-editor">
            <div className="row">
              <label>
                이름
                <input value={draft.name} onChange={(e) => edit({ name: e.target.value })} />
              </label>
              <button
                className="primary"
                onClick={() =>
                  void saveStyle(draft).then((row) => {
                    setDirty(false);
                    setMsg(`저장했습니다 (${new Date(row.updatedAt).toLocaleTimeString()})`);
                  })
                }
              >
                저장
              </button>
              <button
                disabled={!stored || dirty}
                title={!stored || dirty ? "먼저 저장하세요" : ""}
                onClick={() => {
                  if (!stored) return;
                  setStyleFromPreset(stored);
                  go("studio");
                }}
              >
                스튜디오에 적용
              </button>
              {stored &&
                (confirmDelete ? (
                  <span className="small">
                    지울까요? 이미 만든 레시피에는 복사본이 남습니다.{" "}
                    <button onClick={() => void deleteStyle(draft.id).then(() => (setDraft(null), setConfirmDelete(false)))}>지우기</button>{" "}
                    <button onClick={() => setConfirmDelete(false)}>취소</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDelete(true)}>삭제</button>
                ))}
            </div>
            {draft.sampleImages.length > 0 && (
              <div className="samples">
                {draft.sampleImages.map((src, i) => (
                  <img key={i} src={src} alt="샘플" />
                ))}
              </div>
            )}
            {importImage?.id === draft.id && <button disabled={loadingReference || draft.styleRefs.length >= MAX_REFERENCES}
              onClick={() => {
                setLoadingReference(true);
                void importReference(importImage.file).then((imagePath) => {
                  const current = activeDraft.current;
                  if (current?.id !== importImage.id) return;
                  if (!current.styleRefs.some((ref) => ref.imagePath === imagePath) && current.styleRefs.length < MAX_REFERENCES) {
                    edit({ styleRefs: [...current.styleRefs, { imagePath, strength: 1 }] });
                  }
                  setImportImage(undefined);
                }).catch((e) => setMsg(String(e))).finally(() => setLoadingReference(false));
              }}>가져온 이미지를 그림체 레퍼런스로 추가</button>}
            <button disabled={!inApp || !hasToken || submitting || !!queue?.paused} onClick={() => {
              setMsg(null);
              void generateTest(draft).then(() => setMsg("현재 장면에 이 그림체를 적용한 시험 1장을 큐에 넣었습니다.")).catch((e) => setMsg(String(e)));
            }}>현재 장면으로 시험 1장</button>
            <StyleForm preset={draft} onChange={edit} onSettings={(p) => edit({ settings: { ...draft.settings, ...p } })} />
            {dirty && <p className="muted small">저장하지 않은 변경이 있습니다.</p>}
            {msg && <p className="small">{msg}</p>}
            <p className="muted small">시험 1장은 스튜디오에 적용한 뒤 "1장 시험"으로 생성합니다 (캐릭터와 함께 조립되어야 해서).</p>
          </div>
        ) : (
          <p className="muted">왼쪽에서 프리셋을 고르거나 새로 만드세요.</p>
        )}
      </div>
    </section>
  );
}
