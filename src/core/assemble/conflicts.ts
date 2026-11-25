// 4단계 conflicts: 충돌 경고만 만든다. 자동 해결은 하지 않는다 (명세 5.8).

import type { Candidate, LogEntry, Warning } from "./types";

function scopeKey(c: Candidate): string {
  const t = c.target;
  if (t.field === "char") return `char${t.character}`;
  if (t.field === "base") return "base";
  return "uc";
}

/** 서로 같이 쓰면 안 되는 대표 조합 (태그 DB의 conflicts와 별도로 항상 검사) */
const PAIRS: [string, string][] = [
  ["full body", "close-up"],
  ["full body", "portrait"],
  ["full body", "upper body"],
  ["full body", "cowboy shot"],
  ["upper body", "cowboy shot"],
  ["closed eyes", "looking at viewer"],
  ["from above", "from below"],
  ["standing", "sitting"],
  ["standing", "lying"],
  ["sitting", "lying"],
];

export function findConflicts(candidates: Candidate[]): { warnings: Warning[]; log: LogEntry[] } {
  const warnings: Warning[] = [];
  const log: LogEntry[] = [];
  const active = candidates.filter((c) => !c.excluded && c.kind === "tag");

  // 같은 범위(Base / 캐릭터별)로 묶는다. Base 태그는 모든 캐릭터와도 부딪칠 수 있다
  const scopes = new Map<string, Candidate[]>();
  for (const c of active) {
    if (c.target.field === "uc" || c.target.field === "charUc") continue;
    const k = scopeKey(c);
    if (!scopes.has(k)) scopes.set(k, []);
    scopes.get(k)!.push(c);
  }
  const base = scopes.get("base") ?? [];

  const seen = new Set<string>();
  const report = (a: Candidate, b: Candidate, kind: Warning["kind"], why: string) => {
    const key = [a.text, b.text].sort().join("|") + kind;
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push({ kind, message: why, origins: [a.origin, b.origin] });
    log.push({ stage: "conflicts", message: why, origin: a.origin });
  };

  for (const [k, list] of scopes) {
    const pool = k === "base" ? list : [...list, ...base];
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const a = pool[i];
        const b = pool[j];
        if (a.text === b.text) continue;
        // 태그 DB가 적어 둔 충돌
        if (a.entry && b.entry && (a.entry.conflicts.includes(b.entry.id) || b.entry.conflicts.includes(a.entry.id))) {
          report(a, b, "conflict", `같이 쓸 수 없음: ${a.text} ↔ ${b.text}`);
          continue;
        }
        // 하나만 고르는 하위 분류에서 둘 이상 (머리 길이 등)
        if (
          a.entry &&
          b.entry &&
          a.entry.exclusive &&
          a.entry.category === b.entry.category &&
          a.entry.subcategory === b.entry.subcategory &&
          scopeKey(a) === scopeKey(b)
        ) {
          report(a, b, "exclusive", `${a.entry.subcategory}에서 둘을 골랐습니다: ${a.text}, ${b.text}`);
          continue;
        }
        for (const [x, y] of PAIRS) {
          if ((a.text === x && b.text === y) || (a.text === y && b.text === x)) {
            report(a, b, "conflict", `서로 어긋나는 태그: ${a.text} ↔ ${b.text}`);
          }
        }
      }
    }
  }
  return { warnings, log };
}
