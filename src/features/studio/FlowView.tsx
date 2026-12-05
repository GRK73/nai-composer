import type { LogEntry } from "../../core/assemble/types";
import { useStudio } from "../../store/studio";
import { useNav } from "../../store/nav";

const stages: [LogEntry["stage"], string][] = [
  ["collect", "슬롯 수집"], ["derive3d", "3D 판정"], ["visibility", "가림 판정"],
  ["conflicts", "충돌 검사"], ["crossUC", "캐릭터 섞임 방지"], ["budget", "토큰 예산"], ["emit", "요청 조립"],
];

export function FlowView() {
  const result = useStudio((s) => s.result);
  const selectSlot = useStudio((s) => s.selectSlot);
  const go = useNav((s) => s.go);
  return (
    <div className="vault">
      <h2>조립 흐름</h2>
      <p>토큰 약 {result.tokens.estimated} / {result.tokens.limit} · 캐릭터 박스 {result.request.characters.length}개</p>
      {stages.map(([key, label]) => {
        const entries = result.log.filter((entry) => entry.stage === key);
        return <section key={key} className="vault-section">
          <h3>{label}</h3>
          {!entries.length && <p className="muted small">표시할 변경이 없습니다.</p>}
          {entries.map((entry, i) => {
            const id = entry.origin?.slotId;
            return <div key={i} className="row small">
              <span>{entry.message}</span>
              {id && id !== "auto" && <button onClick={() => { selectSlot(id); go("studio"); }}>슬롯 열기</button>}
            </div>;
          })}
        </section>;
      })}
    </div>
  );
}
