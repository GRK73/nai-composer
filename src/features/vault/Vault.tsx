// 보관함 (명세 5.12): 이름 검색과 저장 항목.

import { useState } from "react";
import { useCharacter } from "../../store/character";
import { useLibrary } from "../../store/library";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";
import { StylePresets } from "../style/StylePresets";
import { SceneLibrary } from "./SceneLibrary";
import { HistorySection } from "./HistorySection";

export function Vault() {
  const characters = useLibrary((s) => s.characters);
  const open = useCharacter((s) => s.open);
  const setChar = useStudio((s) => s.setCharacterFromTemplate);
  const go = useNav((s) => s.go);
  const [q, setQ] = useState("");
  const query = q.trim().toLocaleLowerCase();
  const shown = characters.filter((c) => c.name.toLocaleLowerCase().includes(query));
  return (
    <div className="vault">
      <input className="search" placeholder="이름으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
      <section className="vault-section">
        <header className="row">
          <h2>캐릭터 템플릿 {characters.length}</h2>
          <button onClick={() => go("character")}>+ 캐릭터 빌더</button>
        </header>
        <div className="cards">
          {shown.map((c) => (
            <div key={c.id} className="card">
              <strong>{c.name}</strong>
              <span className="muted small">
                {c.data.model === "male" ? "남성" : "여성"} · {new Date(c.updatedAt).toLocaleDateString()}
              </span>
              {c.data.palette.length > 0 && (
                <span className="palette-view">
                  {c.data.palette.map((p, i) => (
                    <span key={i} className="swatch" style={{ background: p.hex }} />
                  ))}
                </span>
              )}
              <span className="row">
                <button onClick={() => (open(c.data), go("character"))}>편집</button>
                <button onClick={() => (setChar(1, c), go("studio"))}>스튜디오 1</button>
                <button onClick={() => (setChar(2, c), go("studio"))}>2</button>
              </span>
            </div>
          ))}
          {shown.length === 0 && <p className="muted small">저장된 캐릭터 템플릿이 없습니다.</p>}
        </div>
      </section>
      <SceneLibrary query={query} />
      <StylePresets query={query} />
      <HistorySection key={query} query={query} />
    </div>
  );
}
