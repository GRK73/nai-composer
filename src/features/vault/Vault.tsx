// 보관함 (시안 6.3). M2에서는 캐릭터 템플릿·그림체 프리셋 섹션만. 씬 레시피·장면 템플릿·생성 기록은 M3.

import { useState } from "react";
import { useCharacter } from "../../store/character";
import { useLibrary } from "../../store/library";
import { useNav } from "../../store/nav";
import { useStudio } from "../../store/studio";
import { StylePresets } from "../style/StylePresets";

export function Vault() {
  const characters = useLibrary((s) => s.characters);
  const open = useCharacter((s) => s.open);
  const setChar = useStudio((s) => s.setCharacterFromTemplate);
  const go = useNav((s) => s.go);
  const [q, setQ] = useState("");
  const shown = characters.filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()));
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
      <StylePresets />
      <section className="vault-section muted small">씬 레시피 · 장면 템플릿 · 생성 기록 섹션은 M3에서 들어옵니다.</section>
    </div>
  );
}
