// 칩 선택기: 분류 탭 + 검색(한글·초성·영어·별칭) + 하위 분류 묶음. 성인 하위 그룹은 접혀 있음 (명세 5.7)
// 무엇이 선택됐는지·누르면 무엇을 할지는 부르는 쪽이 정한다 (스튜디오·캐릭터 빌더가 함께 씀).

import { useMemo, useState } from "react";
import type { TagCategory, TagEntry } from "../../core/model";
import { tagDb } from "../../data/loadTagDb";
import { CATEGORY_LABEL } from "../studio/slotMeta";

function groupKey(e: TagEntry): string {
  return e.group && e.group !== "일반" ? `${e.subcategory} › ${e.group}` : e.subcategory;
}

export interface TagPickerProps {
  categories: TagCategory[];
  isSelected: (entry: TagEntry) => boolean;
  onToggle: (entry: TagEntry) => void;
  /** 이 하위 분류는 보여 주지 않음 (예: HEX 입력을 쓰는 머리색) */
  hideSubcategories?: string[];
}

export function TagPicker({ categories, isSelected, onToggle, hideSubcategories = [] }: TagPickerProps) {
  const [cat, setCat] = useState<TagCategory>(categories[0]);
  const [query, setQuery] = useState("");
  const [showWeak, setShowWeak] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const active = categories.includes(cat) ? cat : categories[0];

  const groups = useMemo(() => {
    const visible = (e: TagEntry) => !hideSubcategories.includes(e.subcategory);
    // 검색어가 있으면 이 화면이 받는 모든 분류에서 찾는다 (탭과 무관)
    const list = query.trim()
      ? tagDb.search(query, { includeWeak: showWeak, limit: 120 }).filter((e) => categories.includes(e.category) && visible(e))
      : tagDb.entries.filter((e) => e.category === active && (showWeak || !e.weak) && visible(e));
    const m = new Map<string, TagEntry[]>();
    for (const e of list) {
      const k = query.trim() ? `검색 결과 · ${CATEGORY_LABEL[e.category]} › ${e.subcategory}` : groupKey(e);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(e);
    }
    return [...m.entries()];
  }, [active, query, showWeak, categories, hideSubcategories]);

  return (
    <div className="picker">
      <div className="picker-head">
        {categories.length > 1 && (
          <div className="tabs small">
            {categories.map((c) => (
              <button key={c} className={c === active ? "on" : ""} onClick={() => setCat(c)}>
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        )}
        <input className="search" placeholder="검색 (한글·초성·영어)" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={showWeak} onChange={(e) => setShowWeak(e.target.checked)} /> 약한 태그
        </label>
      </div>
      <div className="picker-body">
        {groups.length === 0 && <p className="muted">찾는 선택지가 없습니다.</p>}
        {groups.map(([name, items]) => {
          const adult = items.every((e) => e.rating === "r18");
          const isOpen = open[name] ?? !adult;
          return (
            <section key={name} className="chip-group">
              <button className="group-title" onClick={() => setOpen((o) => ({ ...o, [name]: !isOpen }))}>
                {isOpen ? "▾" : "▸"} {name}
                {adult && <span className="badge adult">성인</span>}
                <span className="muted"> {items.length}</span>
              </button>
              {isOpen && (
                <div className="chips">
                  {items.map((e) => (
                    <button
                      key={e.id}
                      className={`chip ${isSelected(e) ? "on" : ""} ${e.weak ? "weak" : ""}`}
                      title={`${e.tag} · 사용량 ${e.postCount.toLocaleString()}${e.aliases.length ? ` · ${e.aliases.slice(0, 4).join(", ")}` : ""}`}
                      onClick={() => onToggle(e)}
                    >
                      {e.nameKo}
                      <small>{e.tag}</small>
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
