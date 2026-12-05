import { useMemo, useState } from "react";
import { estimateCost, hasOpusAllowance } from "../../core/api/cost";
import { MAX_REFERENCES } from "../../core/api/references";
import { assemble } from "../../core/assemble";
import { createReferenceSheet } from "../../core/scenes";
import { referenceSyncHash, SHEET_CANDIDATE_COUNT } from "../../core/sheets";
import { tagDb } from "../../data/loadTagDb";
import { backend, inApp } from "../../lib/backend";
import { importGeneratedReference } from "../../lib/references";
import { useCharacter } from "../../store/character";
import { useLibrary } from "../../store/library";
import { useStudio } from "../../store/studio";
import { ReferenceEditor } from "../common/ReferenceEditor";

export function CharacterReferences() {
  const draft = useCharacter((s) => s.draft);
  const update = useCharacter((s) => s.update);
  const jobs = useStudio((s) => s.jobs);
  const queue = useStudio((s) => s.queue);
  const account = useStudio((s) => s.account);
  const hasToken = useStudio((s) => s.hasToken);
  const submitting = useStudio((s) => s.submitting);
  const generate = useStudio((s) => s.generateReferenceSheet);
  const styles = useLibrary((s) => s.styles);
  const [styleId, setStyleId] = useState("");
  const [error, setError] = useState("");
  const [adopting, setAdopting] = useState(false);
  const style = styles.find((s) => s.id === styleId)?.data;
  const sync = useMemo(() => referenceSyncHash(draft), [draft]);
  const current = jobs.filter((job) => job.sheet?.characterId === draft.id);
  const latest = current.filter((job) => job.sheet?.group === current[0]?.sheet?.group);
  const stale = !!draft.refSyncHash && draft.references.some((ref) => ref.isSheet) && draft.refSyncHash !== sync;
  const assembled = useMemo(() => assemble(createReferenceSheet(draft, style), tagDb.lookup).request, [draft, style]);
  const price = estimateCost(assembled, hasOpusAllowance(account));
  const canAdopt = draft.references.some((ref) => ref.isSheet) || draft.references.length < MAX_REFERENCES;
  return (
    <div className="form">
      {stale && <p role="status" className="notice">외형·체형·기본 의상이 레퍼런스 시트와 달라졌습니다. 현재 캐릭터로 시트를 다시 생성할 수 있습니다.</p>}
      <ReferenceEditor key={draft.id} value={draft.references} mode="character"
        onChange={(references) => {
          if (useCharacter.getState().draft.id !== draft.id) return;
          update((d) => {
            d.references = references;
            if (!references.some((ref) => ref.isSheet)) d.refSyncHash = "";
          });
        }} />
      <h3>레퍼런스 시트 생성</h3>
      <div className="row">
        <label>시트에 사용할 그림체
          <select value={style?.id ?? ""} onChange={(e) => setStyleId(e.target.value)}>
            <option value="">기본 그림체</option>
            {styles.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!inApp || !hasToken || !!queue?.paused || submitting}
          onClick={() => {
            setError("");
            void generate(draft, style).catch((e) => setError(String(e)));
          }}>{SHEET_CANDIDATE_COUNT}장 큐에 넣기</button>
      </div>
      <span className="small muted">예상 {SHEET_CANDIDATE_COUNT * price.estimated} Anlas
        {price.estimated !== price.paid && ` · Opus 할당량 소진 시 ${SHEET_CANDIDATE_COUNT * price.paid} Anlas`}
      </span>
      {!inApp && <span className="small muted">시트 생성은 데스크톱 앱에서 실행할 수 있습니다.</span>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="reference-grid">
        {latest.map((job) => <article className="card" key={job.id}>
          <strong>{job.label}</strong>
          {job.path && job.status === "done" ? <>
            <img className="reference-thumb" src={backend.imageUrl(job.path)} alt="생성된 레퍼런스 시트 후보" />
            <button disabled={!canAdopt || adopting} onClick={() => {
              if (!job.path || !job.sheet) return;
              const hash = job.sheet.hash;
              setAdopting(true);
              setError("");
              void importGeneratedReference(job.path).then((imagePath) => {
                if (useCharacter.getState().draft.id !== draft.id) return;
                update((d) => {
                  const other = d.references.filter((ref) => !ref.isSheet);
                  if (other.length >= MAX_REFERENCES) throw new Error("레퍼런스가 가득 찼습니다.");
                  d.references = [{ imagePath, kind: "character&style", strength: 1, isSheet: true }, ...other];
                  d.refSyncHash = hash;
                });
              }).catch((e) => setError(String(e))).finally(() => setAdopting(false));
            }}>이 시트 사용</button>
          </> : <span className="small muted">{job.error ?? ({ queued: "대기열", waiting: "간격 대기", running: "생성 중", retrying: "재시도", failed: "실패", cancelled: "취소됨", done: "완료" })[job.status]}</span>}
        </article>)}
      </div>
    </div>
  );
}
