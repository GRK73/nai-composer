// 오른쪽: 조립된 결과 (명세 5.3.2). 줄 색 = 출처 슬롯 색, 누르면 그 슬롯으로 이동. 제외된 것은 흐리게 + 이유.

import { useEffect, useState } from "react";
import { MAX_REFERENCES, REFERENCE_KINDS, effectiveSameOutfit } from "../../core/api/references";
import { ReferencePreview } from "../common/ReferenceEditor";
import { estimateCost, hasOpusAllowance } from "../../core/api/cost";
import { backend, inApp } from "../../lib/backend";
import { useStudio, type JobView } from "../../store/studio";
import { originColor } from "./slotMeta";
import { VariationDialog } from "./VariationDialog";
import { MAX_SEED } from "../../core/variation";

async function copy(text: string) {
  await navigator.clipboard.writeText(text);
}

const STATUS_KO: Record<JobView["status"], string> = {
  queued: "대기열",
  waiting: "간격 대기",
  running: "생성 중",
  retrying: "재시도 준비",
  done: "완료",
  failed: "실패",
  cancelled: "취소됨",
};

function Countdown({ job }: { job: JobView }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);
  if (job.status !== "waiting" || job.waitSecs === undefined || !job.waitStarted) return null;
  const left = Math.max(0, job.waitSecs - (Date.now() - job.waitStarted) / 1000);
  return <span className="muted"> {left.toFixed(1)}초</span>;
}

export function ResultPanel() {
  const result = useStudio((s) => s.result);
  const select = useStudio((s) => s.selectSlot);
  const generate = useStudio((s) => s.generateOne);
  const toggleCrossUc = useStudio((s) => s.toggleCrossUc);
  const jobs = useStudio((s) => s.jobs);
  const hasToken = useStudio((s) => s.hasToken);
  const queue = useStudio((s) => s.queue);
  const account = useStudio((s) => s.account);
  const lastError = useStudio((s) => s.lastError);
  const [copied, setCopied] = useState<string | null>(null);
  const [varying, setVarying] = useState(false);
  const [seedError, setSeedError] = useState("");
  const seed = useStudio((s) => s.recipe.seed);
  const setSeed = useStudio((s) => s.setSeed);
  const recipeId = useStudio((s) => s.recipe.id);
  const submitting = useStudio((s) => s.submitting);
  const busy = !!queue?.running || !!queue?.pending.length;

  const r = result.request;
  const pct = Math.min(100, (result.tokens.estimated / result.tokens.limit) * 100);
  const cost = estimateCost(r, hasOpusAllowance(account));
  const referenceOverflow = r.references.length > MAX_REFERENCES;
  const latest = jobs.find((j) => j.status === "done" && j.path);

  const doCopy = async (key: string, text: string) => {
    await copy(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1200);
  };
  const all = [
    `Base Prompt\n${r.base}`,
    ...r.characters.map((c, i) => `Character Prompt ${i + 1}\n${c.prompt}\n\nCharacter UC ${i + 1}\n${c.uc}`),
    `Undesired Content\n${r.uc}`,
  ].join("\n\n");

  return (
    <div className="panel result">
      <div className="token-bar" title="토큰 수는 추정치 (V5 토크나이저 미공개)">
        <div className="fill" style={{ width: `${pct}%`, background: pct > 100 ? "var(--danger)" : undefined }} />
        <span>
          토큰 약 {result.tokens.estimated} / {result.tokens.limit}
        </span>
      </div>

      {result.warnings.length > 0 && (
        <ul className="warnings">
          {result.warnings.map((w, i) => (
            <li key={i} className={w.kind}>
              {w.message}
            </li>
          ))}
        </ul>
      )}

      {result.blocks.map((b) => {
        const text = b.copyText ?? (b.key === "base" ? r.base : b.key === "uc" ? r.uc : b.key.startsWith("charUc") ? r.characters.find((c) => `charUc${c.index}` === b.key)?.uc ?? "" : r.characters.find((c) => `char${c.index}` === b.key)?.prompt ?? "");
        if (!b.lines.length) return null;
        return (
          <section key={b.key} className="block">
            <header>
              <h3>{b.title}</h3>
              <button onClick={() => doCopy(b.key, text)}>{copied === b.key ? "복사됨" : "복사"}</button>
            </header>
            <div className="lines">
              {b.lines.map((l, i) => (
                <div className="cross-uc-line" key={i}>
                  <button
                    className={`line ${l.kind} ${l.excluded ? "excluded" : ""}`}
                    style={{ borderColor: originColor(l.origin) }}
                    title={l.excluded ? `제외: ${l.excluded}` : l.origin.slotType === "auto" ? "자동" : "누르면 출처 슬롯으로"}
                    onClick={() => l.origin.slotType !== "auto" && select(l.origin.slotId)}
                  >
                    {l.crossUcFor && <small>자동 UC · </small>}{l.text}
                    {l.excluded && <em> ({l.excluded})</em>}
                  </button>
                  {l.crossUcFor && l.crossUcKey && (!l.excluded || l.excluded === "직접 제외") && <button className="small"
                    aria-label={`${l.text} 자동 UC ${l.excluded ? "복원" : "제외"}`}
                    onClick={() => toggleCrossUc(l.crossUcFor!, l.crossUcKey!)}>{l.excluded ? "복원" : "제외"}</button>}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {r.references.length > 0 && <details className="block">
        <summary>첨부 레퍼런스 {r.references.length}장</summary>
        <div className="reference-grid">
          {r.references.map((ref, i) => <article className="card" key={`${ref.imagePath}:${i}`}>
            <ReferencePreview asset={ref.imagePath} alt={REFERENCE_KINDS[ref.kind]} />
            <strong>{REFERENCE_KINDS[ref.kind]} · {ref.strength.toFixed(1)}</strong>
            {effectiveSameOutfit(ref.kind, ref.preferSameOutfit) !== undefined && <span className="small">같은 의상 선호 {effectiveSameOutfit(ref.kind, ref.preferSameOutfit) ? "켬" : "끔"}</span>}
            {ref.origin && <button onClick={() => select(ref.origin!.slotId)}>출처 슬롯</button>}
          </article>)}
        </div>
      </details>}
      <div className="cost muted small">
        {r.settings.width}×{r.settings.height} · {r.settings.steps} steps · 레퍼런스 {r.references.length}장 ·{" "}
        예상 {cost.estimated} Anlas{cost.paid !== cost.estimated ? ` · Opus 할당량 소진 시 ${cost.paid} Anlas` : ""}
      </div>

      <label className="seed-input">고정 시드
        <input key={`${recipeId}:${seed ?? ""}`} type="number" min={1} max={MAX_SEED} step={1} defaultValue={seed}
          placeholder="비우면 무작위" onChange={(e) => setSeedError(e.currentTarget.validity.valid ? "" : "올바른 정수 시드를 입력하세요.")}
          onBlur={(e) => {
            if (e.currentTarget.validity.valid) setSeed(e.currentTarget.value ? e.currentTarget.valueAsNumber : undefined);
          }} />
      </label>
      {seedError && <p className="error small">{seedError}</p>}
      <div className="actions">
        <button onClick={() => doCopy("all", all)}>{copied === "all" ? "복사됨" : "전체 복사"}</button>
        <button className="primary" disabled={!inApp || !hasToken || queue?.paused || submitting || !!seedError || referenceOverflow || result.warnings.some((w) => w.kind === "placeholder")} onClick={() => void generate()} title={!inApp ? "앱에서만 생성할 수 있습니다" : !hasToken ? "설정에서 토큰을 넣어 주세요" : ""}>
          1장 시험
        </button>
        <button onClick={() => setVarying(true)}>변형 생성</button>
      </div>
      {varying && <VariationDialog close={() => setVarying(false)} />}
      {busy && (
        <div className="row small">
          <span>대기 {queue?.pending.length ?? 0}장 · 예상 간격 대기 약 {Math.round((queue?.pending.length ?? 0) * 11.5)}초</span>
          {!queue?.paused && <button onClick={() => void backend.queue("pause")}>일시정지</button>}
          <button onClick={() => void backend.queue("cancel")}>큐 모두 취소</button>
        </div>
      )}
      {queue?.paused && (
        <p className="notice">
          큐가 멈췄습니다 ({queue.pauseReason === "payment" ? "Anlas 부족 402" : queue.pauseReason === "token" ? "토큰 문제" : "사용자"}).{" "}
          <button onClick={() => void backend.queue("resume")}>다시 시작</button>
        </p>
      )}
      {lastError && <p className="error">{lastError}</p>}

      {jobs.length > 0 && (
        <div className="jobs">
          {[...jobs.filter((j) => ["queued", "waiting", "running", "retrying"].includes(j.status)), ...jobs.filter((j) => ["done", "failed", "cancelled"].includes(j.status)).slice(0, 6)].map((j) => (
            <div key={j.id} className={`job ${j.status}`}>
              <span>{STATUS_KO[j.status]}</span>
              {j.status === "waiting" && <Countdown job={j} />}
              {j.label && <span className="small"> {j.label}</span>}
              <span className="muted small"> 시드 {j.seed}</span>
              {(["queued", "waiting", "running", "retrying"].includes(j.status)) && (
                <button className="x" onClick={() => void backend.queue("cancel", j.id)}>
                  취소
                </button>
              )}
              {j.error && <div className="error small">{j.error}</div>}
            </div>
          ))}
        </div>
      )}
      {latest?.path && <img className="preview" src={backend.imageUrl(latest.path)} alt="마지막 결과" />}
    </div>
  );
}
