// 앱 껍데기: 전역 상단 바 + 화면 전환 (CLAUDE.md 6장)

import { useEffect } from "react";
import { CharacterBuilder } from "./features/character/CharacterBuilder";
import { Settings } from "./features/settings/Settings";
import { ResultPanel } from "./features/studio/ResultPanel";
import { SlotEditor } from "./features/studio/SlotEditor";
import { SlotList } from "./features/studio/SlotList";
import { Vault } from "./features/vault/Vault";
import { backend, devLog, inApp } from "./lib/backend";
import { recentHistory } from "./lib/db";
import { useLibrary } from "./store/library";
import { useNav, type Screen } from "./store/nav";
import { useStudio } from "./store/studio";

const SCREENS: { key: Screen; label: string }[] = [
  { key: "studio", label: "스튜디오" },
  { key: "character", label: "캐릭터" },
  { key: "vault", label: "보관함" },
  { key: "flow", label: "흐름 보기" },
];

function AccountChip() {
  const account = useStudio((s) => s.account);
  const loading = useStudio((s) => s.accountLoading);
  const hasToken = useStudio((s) => s.hasToken);
  const refresh = useStudio((s) => s.refreshAccount);
  if (!inApp) return <span className="account muted">브라우저 미리보기</span>;
  if (!hasToken) return <span className="account muted">토큰 없음</span>;
  return (
    <button className="account" onClick={() => void refresh()} title="누르면 다시 조회 (6~17초 간격 규칙 적용)">
      {loading && "조회 중… "}
      {account ? (
        <>
          {account.opusUsage ? `Opus ${account.opusUsage.percent}%` : account.tierName} · Anlas {account.anlas?.toLocaleString() ?? "?"}
        </>
      ) : (
        !loading && "계정 조회"
      )}
    </button>
  );
}

export default function App() {
  const screen = useNav((s) => s.screen);
  const setScreen = useNav((s) => s.go);
  const loadLibrary = useLibrary((s) => s.load);
  const refreshToken = useStudio((s) => s.refreshToken);
  const refreshAccount = useStudio((s) => s.refreshAccount);
  const onJob = useStudio((s) => s.onJobEvent);
  const setQueue = useStudio((s) => s.setQueue);

  useEffect(() => {
    const offs: (() => void)[] = [];
    void backend.onJob(onJob).then((f) => offs.push(f));
    void backend.onQueue(setQueue).then((f) => offs.push(f));
    void (async () => {
      // DB를 먼저 열어 마이그레이션 오류가 바로 드러나게 한다
      await recentHistory(1)
        .then((rows) => devLog("info", `DB 열림 (기록 ${rows.length}건 확인)`))
        .catch((e) => {
          devLog("error", `DB 열기 실패: ${e}`);
          useStudio.setState({ lastError: `DB 열기 실패: ${e}` });
        });
      void loadLibrary();
      await refreshToken();
      if (useStudio.getState().hasToken) void refreshAccount();
    })();
    return () => offs.forEach((f) => f());
  }, [onJob, setQueue, refreshToken, refreshAccount, loadLibrary]);

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">NAI Composer</strong>
        <nav className="tabs">
          {SCREENS.map((s) => (
            <button key={s.key} className={screen === s.key ? "on" : ""} onClick={() => setScreen(s.key)}>
              {s.label}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <AccountChip />
        <button className={`gear ${screen === "settings" ? "on" : ""}`} onClick={() => setScreen("settings")} title="설정">
          설정
        </button>
      </header>
      <main>
        {screen === "studio" && (
          <div className="studio">
            <SlotList />
            <SlotEditor />
            <ResultPanel />
          </div>
        )}
        {screen === "settings" && <Settings />}
        {screen === "character" && <CharacterBuilder />}
        {screen === "vault" && <Vault />}
        {screen === "flow" && <Placeholder title="흐름 보기" when="M3" />}
      </main>
    </div>
  );
}

function Placeholder({ title, when }: { title: string; when: string }) {
  return (
    <div className="placeholder">
      <h2>{title}</h2>
      <p className="muted">{when} 단계에서 만듭니다. 진행 상황은 BUILD_PLAN.md에 있습니다.</p>
    </div>
  );
}
