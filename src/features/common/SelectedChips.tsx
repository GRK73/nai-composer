// 고른 선택지 목록: 색(색을 붙일 수 있는 아이템만) · 가중치 · 빼기

import type { SelectedTag, TagAssign, TagEntry } from "../../core/model";
import { tagDb } from "../../data/loadTagDb";

export const BASIC_COLORS = ["black", "white", "grey", "brown", "red", "pink", "orange", "yellow", "green", "blue", "aqua", "purple"];

export interface SelectedChipsProps {
  list: SelectedTag[];
  onChange: (entryId: string, patch: Partial<SelectedTag>) => void;
  onRemove: (entryId: string) => void;
  /** 색 선택지 앞에 보여 줄 팔레트 색 (이름, 색 이름) */
  paletteColors?: { label: string; color: string }[];
  empty?: string;
  /** 넣을 곳·역할 선택지 (구도·자세 슬롯의 2인 장면). undefined를 돌려주면 표시하지 않음 */
  assignOptions?: (entry: TagEntry) => { value: TagAssign | ""; label: string }[] | undefined;
}

export function SelectedChips({ list, onChange, onRemove, paletteColors = [], empty, assignOptions }: SelectedChipsProps) {
  if (!list.length) return <p className="muted small">{empty ?? "아래에서 선택지를 누르면 여기에 쌓입니다."}</p>;
  return (
    <div className="selected">
      {list.map((sel) => {
        const e = tagDb.lookup(sel.entryId);
        if (!e) return null;
        const assigns = assignOptions?.(e);
        return (
          <div key={sel.entryId} className="sel">
            <span className="sel-name" title={e.tag}>
              {e.nameKo}
            </span>
            {e.colorable && (
              <select value={sel.color ?? ""} onChange={(ev) => onChange(e.id, { color: ev.target.value || undefined })} title="색">
                <option value="">색 없음</option>
                {paletteColors.length > 0 && (
                  <optgroup label="팔레트">
                    {paletteColors.map((p) => (
                      <option key={`p-${p.label}`} value={p.color}>
                        {p.label} ({p.color})
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="기본 색">
                  {BASIC_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}
            {assigns && (
              <select
                value={assigns.some((a) => a.value === sel.assign) ? sel.assign : ""}
                onChange={(ev) => onChange(e.id, { assign: (ev.target.value || undefined) as TagAssign | undefined })}
                title={e.interaction ? "넣을 곳·역할 (→ 는 source#/target#)" : "넣을 곳"}
                aria-label={`${e.nameKo} 넣을 곳`}
              >
                {assigns.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            )}
            <input
              type="number"
              step={0.05}
              min={-3}
              max={3}
              placeholder="1"
              value={sel.weight ?? ""}
              title="가중치 (비우면 1)"
              onChange={(ev) => onChange(e.id, { weight: ev.target.value === "" ? undefined : Number(ev.target.value) })}
            />
            <button className="x" onClick={() => onRemove(e.id)} title="빼기">
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
