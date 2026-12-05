import { useEffect, useState } from "react";
import { backend, inApp } from "../../lib/backend";
import { readHistorySnapshot, recentHistory, type HistoryRow } from "../../lib/db";
import { migrateRecipe } from "../../lib/repo";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";

const PAGE_SIZE = 24;

export function HistorySection({ query }: { query: string }) {
  const openRecipe = useStudio((s) => s.openRecipe);
  const revision = useStudio((s) => s.historyRevision);
  const go = useNav((s) => s.go);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void recentHistory(PAGE_SIZE + 1, query, page * PAGE_SIZE).then((rows) => {
      if (active) { setHistory(rows); setError(""); }
    }).catch((e) => { if (active) setError(String(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, page, revision]);

  async function reopen(row: HistoryRow) {
    setError("");
    try {
      const { recipe, seed } = await readHistorySnapshot(row.id);
      openRecipe({ ...migrateRecipe(recipe), id: `recipe_${crypto.randomUUID()}`, seed });
      go("studio");
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section className="vault-section">
      <h2>생성 기록</h2>
      {!inApp && <p className="muted small">데스크톱 앱에서 생성한 이미지가 여기에 표시됩니다.</p>}
      {inApp && !loading && !history.length && <p className="muted small">표시할 생성 기록이 없습니다.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cards history-cards">
        {history.slice(0, PAGE_SIZE).map((row) => <article key={row.id} className="card">
          <img src={backend.imageUrl(row.image_path)} alt="" loading="lazy" />
          <strong>{row.recipe_name || "저장된 장면"}</strong>
          <small>{new Date(row.created_at).toLocaleString()} · 시드 {row.seed} · {row.format.toUpperCase()}</small>
          <button onClick={() => void reopen(row)}>레시피로 다시 열기</button>
        </article>)}
      </div>
      {(page > 0 || history.length > PAGE_SIZE) && <div className="row">
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page + 1} 페이지</span>
        <button disabled={history.length <= PAGE_SIZE} onClick={() => setPage(page + 1)}>다음</button>
      </div>}
    </section>
  );
}
