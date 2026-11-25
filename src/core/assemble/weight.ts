// V5 수치 가중치 출력: `1.2::tag::`
// 파서 함정 (novelai-prompt-builder-v5 스킬):
//  - 숫자로 끝나는 이름 바로 뒤 `::`는 가중치로 읽혀 그림이 깨짐 → `0.45::artist:as109, ::`
//  - `)` 바로 뒤 `::` → 공백을 둠 `(ahemaru) ::`
//  - 연도 태그(`year 2024`)에 가중치를 붙이면 깨짐 → 가중치 무시

const YEAR_TAG = /^year \d{4}$/i;

export function isYearTag(text: string): boolean {
  return YEAR_TAG.test(text.trim());
}

export function formatNumber(w: number): string {
  return Number(w.toFixed(2)).toString();
}

/** 가중치가 없거나 1이면 그대로. 연도 태그는 가중치를 붙이지 않는다. */
export function weighted(text: string, weight?: number): string {
  const t = text.trim();
  if (weight === undefined || weight === 1 || Number.isNaN(weight)) return t;
  if (isYearTag(t)) return t;
  let body = t;
  if (/\d$/.test(body)) body += ", ";
  else if (/\)$/.test(body)) body += " ";
  return `${formatNumber(weight)}::${body}::`;
}

/** 칸 사이 슬라이더 값 → 가까운 단계 + 가중치 (명세 5.1.3: 3.5 → 1.2::large breasts::) */
export function stepWeight(value: number, steps: string[]): { tag: string; weight?: number } {
  const v = Math.min(Math.max(value, 0), steps.length - 1);
  // 가장 가까운 단계 (정확히 가운데면 아래 단계). 차이 1칸 = 가중치 0.4
  const step = v - Math.floor(v) > 0.5 ? Math.ceil(v) : Math.floor(v);
  const diff = v - step;
  if (Math.abs(diff) < 1e-9) return { tag: steps[step] };
  return { tag: steps[step], weight: Number((1 + diff * 0.4).toFixed(2)) };
}
