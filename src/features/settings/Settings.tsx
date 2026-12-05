// 설정 (명세 5.13): 토큰(키체인) · 계정 정보. 나머지 항목은 이후 단계에서.

import { useState } from "react";
import { backend, inApp } from "../../lib/backend";
import { useStudio } from "../../store/studio";
import { MAX_CROSS_UC_LIMIT } from "../../core/assemble/crossUC";
import { MAX_VARIATION_LIMIT } from "../../core/variation";
import source from "../../data/generated/source.json";

export function Settings() {
  const hasToken = useStudio((s) => s.hasToken);
  const refreshToken = useStudio((s) => s.refreshToken);
  const refreshAccount = useStudio((s) => s.refreshAccount);
  const account = useStudio((s) => s.account);
  const [value, setValue] = useState("");
  const limit = useStudio((s) => s.variationLimit);
  const saveLimit = useStudio((s) => s.setVariationLimit);
  const [limitMessage, setLimitMessage] = useState("");
  const crossLimit = useStudio((s) => s.crossUcLimit);
  const saveCross = useStudio((s) => s.setCrossUcLimit);
  const [crossMessage, setCrossMessage] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const save = async () => {
    setMsg(null);
    try {
      await backend.setToken(value);
      setValue("");
      await refreshToken();
      setMsg("저장했습니다. 토큰은 OS 키체인에만 있고 화면·파일·로그에는 남지 않습니다.");
      void refreshAccount();
    } catch (e) {
      setMsg(String(e));
    }
  };
  const clear = async () => {
    try {
      await backend.clearToken();
      await refreshToken();
      setMsg("토큰을 지웠습니다.");
    } catch (e) {
      setMsg(String(e));
    }
  };

  return (
    <div className="settings">
      <section>
        <h2>NovelAI 토큰</h2>
        {!inApp && <p className="notice">브라우저 미리보기에서는 토큰을 저장할 수 없습니다. `npm run tauri dev`로 앱을 실행하세요.</p>}
        <p>
          상태: <strong>{hasToken ? "저장됨" : "없음"}</strong>
        </p>
        <p className="muted small">NovelAI 계정 설정 → Account → Get Persistent API Token 에서 받은 `pst-` 토큰만 받습니다. 계정은 하나만 등록합니다.</p>
        <div className="row">
          <input type="password" autoComplete="off" placeholder="pst-..." value={value} onChange={(e) => setValue(e.target.value)} disabled={!inApp} />
          <button className="primary" onClick={() => void save()} disabled={!inApp || !value.trim()}>
            저장
          </button>
          <button onClick={() => void clear()} disabled={!inApp || !hasToken}>
            지우기
          </button>
        </div>
        {msg && <p className="small">{msg}</p>}
      </section>
      <section>
        <h2>계정</h2>
        {account ? (
          <p>
            {account.tierName} · Anlas {account.anlas?.toLocaleString() ?? "?"}
            {account.opusUsage && ` · Opus V5 ${account.opusUsage.percent}%`}
          </p>
        ) : (
          <p className="muted">아직 조회하지 않았습니다.</p>
        )}
        <button onClick={() => void refreshAccount()} disabled={!inApp || !hasToken}>
          다시 조회
        </button>
        <p className="muted small">계정 조회도 생성과 같은 줄을 서므로, 직전 호출 뒤 6~17초가 지나야 나갑니다.</p>
      </section>
      <section>
        <h2>변형 생성</h2>
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          const input = new FormData(e.currentTarget).get("limit");
          void saveLimit(Number(input)).then(() => setLimitMessage("상한을 저장했습니다.")).catch((error) => setLimitMessage(String(error)));
        }}>
          <label>한 번에 생성할 최대 장수
            <input key={limit} name="limit" type="number" min={1} max={MAX_VARIATION_LIMIT} defaultValue={limit} required />
          </label>
          <button type="submit">상한 저장</button>
        </form>
        {limitMessage && <p className="small" role="status">{limitMessage}</p>}
      </section>
      <section>
        <h2>캐릭터 자동 UC</h2>
        <form className="row" onSubmit={(e) => {
          e.preventDefault();
          const input = new FormData(e.currentTarget).get("crossLimit");
          void saveCross(Number(input)).then(() => setCrossMessage("자동 UC 상한을 저장했습니다.")).catch((error) => setCrossMessage(String(error)));
        }}>
          <label>캐릭터당 최대 태그 수
            <input key={crossLimit} name="crossLimit" type="number" min={0} max={MAX_CROSS_UC_LIMIT} defaultValue={crossLimit} required />
          </label>
          <button type="submit">자동 UC 설정 저장</button>
        </form>
        {crossMessage && <p className="small" role="status">{crossMessage}</p>}
      </section>
      <section>
        <h2>태그 데이터</h2>
        <p className="muted small">
          원천: {source.source} · 빌드 {source.builtAt.slice(0, 10)} · 다시 빌드는 `npm run tags`
        </p>
        <p className="muted small">
          선택지와 내보내는 태그 이름은 V5 학습 시기 스냅샷({source.baseline}) 기준입니다. 그 뒤 Danbooru에서 바뀐 이름은 입력하면 V5 이름으로 바꾸고
          {source.latest ? ` (비교: ${source.latest})` : ""}, 그 뒤에 생긴 태그는 경고합니다.
        </p>
      </section>
    </div>
  );
}
