// 그림체 프리셋 편집 폼 (명세 5.2): 그림체 문자열(작가 자동완성) · UC · 생성 설정
// 스튜디오 그림체 슬롯과 보관함의 프리셋 편집이 함께 쓴다.

import { useEffect, useMemo, useState } from "react";
import { SIZE_PRESETS } from "../../core/api/presets";
import type { GenSettings, StylePreset } from "../../core/model";
import { ReferenceEditor } from "../common/ReferenceEditor";

type ArtistRow = [string, number];
let artistCache: ArtistRow[] | null = null;
async function loadArtists(): Promise<ArtistRow[]> {
  if (!artistCache) artistCache = (await import("../../data/generated/artist-index.json")).default as ArtistRow[];
  return artistCache;
}

/** 쉼표로 나눈 마지막 조각에서 가중치·artist: 접두어를 뗀 검색어 */
function currentQuery(text: string): string {
  const last = text.split(",").pop() ?? "";
  return last.replace(/^\s*-?[\d.]+::/, "").replace(/^\s*artist:/i, "").replace(/::\s*$/, "").trim().toLowerCase();
}

function ArtistField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [artists, setArtists] = useState<ArtistRow[]>([]);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    void loadArtists().then(setArtists);
  }, []);
  const q = currentQuery(value);
  const hits = useMemo(() => {
    if (q.length < 2) return [];
    const starts = artists.filter(([n]) => n.startsWith(q));
    const has = artists.filter(([n]) => !n.startsWith(q) && n.includes(q));
    return [...starts, ...has].slice(0, 8);
  }, [q, artists]);
  const pick = (name: string) => {
    const parts = value.split(",");
    const last = parts.pop() ?? "";
    const weight = last.match(/^\s*(-?[\d.]+::)/)?.[1] ?? "";
    // 숫자로 끝나는 이름 뒤 `::` 함정은 사용자가 가중치를 닫을 때 생기므로 여기서는 이름만 넣는다
    parts.push(`${parts.length ? " " : ""}${weight}artist:${name}`);
    onChange(parts.join(","));
  };
  return (
    <div className="artist-field">
      <textarea
        rows={3}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setFocused(true);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder="1.1::artist:ningen_mame::, 0.7::artist:karameru::, year 2025, high complexity"
      />
      {focused && hits.length > 0 && (
        <div className="suggest">
          {hits.map(([n, c]) => (
            <button key={n} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n)}>
              artist:{n} <span className="muted small">{c.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StyleForm({
  preset,
  onChange,
  onSettings,
}: {
  preset: StylePreset;
  onChange: (patch: Partial<StylePreset>) => void;
  onSettings: (patch: Partial<GenSettings>) => void;
}) {
  const st = preset.settings;
  const size = `${st.width}x${st.height}`;
  return (
    <div className="form">
      <label>
        그림체 문자열 <span className="muted">(작가·스타일 태그. 쓴 그대로 Base에 들어감. 작가 이름을 치면 자동완성)</span>
        <ArtistField value={preset.rawStyle ?? ""} onChange={(v) => onChange({ rawStyle: v })} />
      </label>
      {preset.sourceModel && (
        <p className="muted small">
          원본 모델: <strong>{preset.sourceModel}</strong>
          {!/v5|diffusion 5/i.test(preset.sourceModel) && " — V5가 아닌 모델에서 온 그림체라 V5에서는 다르게 나올 수 있습니다."}
        </p>
      )}
      <ReferenceEditor key={preset.id} mode="style" value={preset.styleRefs.map((ref) => ({ ...ref, kind: "style" }))}
        onChange={(refs) => onChange({ styleRefs: refs.map(({ imagePath, strength }) => ({ imagePath, strength })) })} />
      <label>
        그림체 UC
        <textarea rows={2} value={preset.uc} onChange={(e) => onChange({ uc: e.target.value })} />
      </label>
      <div className="row">
        <label>
          크기
          <select
            value={size}
            onChange={(e) => {
              const [w, h] = e.target.value.split("x").map(Number);
              onSettings({ width: w, height: h });
            }}
          >
            {![...SIZE_PRESETS.normal, ...SIZE_PRESETS.large].some(([w, h]) => `${w}x${h}` === size) && <option value={size}>{st.width}×{st.height} (가져온 크기)</option>}
            <optgroup label="보통 (Opus 무료 조건 안)">
              {SIZE_PRESETS.normal.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                </option>
              ))}
            </optgroup>
            <optgroup label="크게 (Anlas 발생)">
              {SIZE_PRESETS.large.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Steps
          <input type="number" min={1} max={50} value={st.steps} onChange={(e) => onSettings({ steps: Number(e.target.value) })} />
        </label>
        <label>
          Guidance
          <input type="number" min={0} max={10} step={0.1} value={st.scale} onChange={(e) => onSettings({ scale: Number(e.target.value) })} />
        </label>
        <label>
          Rescale
          <input type="number" min={0} max={1} step={0.02} value={st.cfgRescale} onChange={(e) => onSettings({ cfgRescale: Number(e.target.value) })} />
        </label>
      </div>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={st.qualityTags} onChange={(e) => onSettings({ qualityTags: e.target.checked })} /> Quality Tags
        </label>
        <label>
          UC 프리셋
          <select value={st.ucPreset} onChange={(e) => onSettings({ ucPreset: e.target.value as GenSettings["ucPreset"] })}>
            <option value="none">없음</option>
            <option value="light">Light</option>
            <option value="heavy">Heavy</option>
            <option value="human">Human Focus</option>
          </select>
        </label>
        <label>
          형식
          <select value={st.imageFormat} onChange={(e) => onSettings({ imageFormat: e.target.value as "png" | "webp" })}>
            <option value="png">PNG</option>
            <option value="webp">WebP (필드 미확인)</option>
          </select>
        </label>
      </div>
    </div>
  );
}
