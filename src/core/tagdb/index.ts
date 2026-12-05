// 태그 DB: 선택지(TagEntry) 조회·검색, 자유 입력 검사 (명세 4장).
// 데이터는 scripts/build-tag-index.mjs가 만든 JSON을 주입받는다 (이 모듈은 파일을 직접 읽지 않음).

import Fuse from "fuse.js";
import { getChoseong } from "es-hangul";
import type { TagCategory, TagEntry } from "../model";

/** [태그, 사용량, "별칭1,별칭2"?] */
export type IndexRow = [string, number] | [string, number, string];

export interface Replacements {
  renamed: Record<string, string>;
  retired: Record<string, string>;
  autoReplace: Record<string, string>;
}

export interface TagDb {
  entries: TagEntry[];
  byId: Map<string, TagEntry>;
  lookup: (id: string) => TagEntry | undefined;
  search: (query: string, opts?: SearchOptions) => TagEntry[];
  check: (input: string) => TagCheck;
  /** 카테고리 → 하위 분류 → 항목 (화면 탭·그룹 순서 = 파일 순서) */
  tree: Map<TagCategory, Map<string, TagEntry[]>>;
}

export interface SearchOptions {
  category?: TagCategory;
  includeWeak?: boolean;
  limit?: number;
}

/** V5 기준일 뒤에 Danbooru에서 생긴 변화 (scripts/build-tag-index.mjs가 만듦) */
export interface PostBaseline {
  baseline: string;
  latest: string | null;
  /** 새 이름 → 기준일 이름 */
  renamedAfter: Record<string, string>;
  /** 기준일에 없던 태그 [태그, 사용량] */
  newTags: [string, number][];
}

export type TagCheck =
  | { status: "ok"; tag: string; count: number }
  /** afterBaseline: 기준일 뒤에 생긴 새 이름이라 V5 이름으로 바꿈 */
  | { status: "alias"; tag: string; canonical: string; count: number; afterBaseline?: boolean }
  /** V5 기준일 뒤에 생긴 태그 → 모델이 모를 수 있음 */
  | { status: "newer"; tag: string; count: number }
  | { status: "renamed"; tag: string; replacement: string }
  | { status: "retired"; tag: string; hint: string; replacement?: string }
  | { status: "weak"; tag: string; count: number }
  | { status: "unknown"; tag: string; suggestions: string[] };

const CHOSUNG_ONLY = /^[ㄱ-ㅎ\s]+$/;

/** 선택지 id 규칙 (scripts/build-tag-index.mjs의 slug와 같아야 함): "outfit.pleated_skirt" */
export function entryIdOf(category: TagCategory, tag: string): string {
  return `${category}.${tag.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
}

export function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ");
}

export function createTagDb(entries: TagEntry[], index: IndexRow[], replacements: Replacements, post?: PostBaseline): TagDb {
  const newTags = new Map(post?.newTags ?? []);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const tree = new Map<TagCategory, Map<string, TagEntry[]>>();
  for (const e of entries) {
    if (!tree.has(e.category)) tree.set(e.category, new Map());
    const subs = tree.get(e.category)!;
    if (!subs.has(e.subcategory)) subs.set(e.subcategory, []);
    subs.get(e.subcategory)!.push(e);
  }

  const fuse = new Fuse(entries, {
    keys: [
      { name: "nameKo", weight: 3 },
      { name: "tag", weight: 2 },
      { name: "aliases", weight: 1 },
    ],
    threshold: 0.3,
    ignoreLocation: true,
    includeScore: true,
  });

  // 검사기용 색인
  const counts = new Map<string, number>();
  const aliasOf = new Map<string, string>();
  for (const row of index) {
    counts.set(row[0], row[1]);
    if (row[2]) for (const a of row[2].split(",")) if (!aliasOf.has(a)) aliasOf.set(a, row[0]);
  }
  const renamedTargets = new Set(Object.values(replacements.renamed));

  function search(query: string, opts: SearchOptions = {}): TagEntry[] {
    const q = normalizeQuery(query);
    const limit = opts.limit ?? 50;
    const pool = (e: TagEntry) => (!opts.category || e.category === opts.category) && (opts.includeWeak || !e.weak);
    if (!q) return entries.filter(pool).slice(0, limit);
    let found: TagEntry[];
    if (CHOSUNG_ONLY.test(q)) {
      // 초성만 입력: 이름 초성에 포함 (명세 4.4)
      const c = q.replace(/\s/g, "");
      found = entries.filter((e) => e.chosung.includes(c) || e.aliases.some((a) => getChoseong(a.replace(/\s/g, "")).includes(c)));
      found.sort((a, b) => Number(!a.chosung.startsWith(c)) - Number(!b.chosung.startsWith(c)) || b.postCount - a.postCount);
    } else {
      // 일치도 → 사용량
      const res = fuse.search(q);
      res.sort((a, b) => {
        const exactA = a.item.tag === q || a.item.nameKo === q ? -1 : 0;
        const exactB = b.item.tag === q || b.item.nameKo === q ? -1 : 0;
        if (exactA !== exactB) return exactA - exactB;
        const ds = (a.score ?? 0) - (b.score ?? 0);
        return Math.abs(ds) > 0.05 ? ds : b.item.postCount - a.item.postCount;
      });
      found = res.map((r) => r.item);
    }
    return found.filter(pool).slice(0, limit);
  }

  function check(input: string): TagCheck {
    const tag = normalizeQuery(input);
    if (replacements.renamed[tag]) return { status: "renamed", tag, replacement: replacements.renamed[tag] };
    if (replacements.retired[tag]) return { status: "retired", tag, hint: replacements.retired[tag], replacement: replacements.autoReplace[tag] };
    if (renamedTargets.has(tag)) return { status: "ok", tag, count: counts.get(tag) ?? 0 };
    const count = counts.get(tag);
    if (count !== undefined) return count < 1000 ? { status: "weak", tag, count } : { status: "ok", tag, count };
    const renamedTo = post?.renamedAfter[tag];
    if (renamedTo) return { status: "alias", tag, canonical: renamedTo, count: counts.get(renamedTo) ?? 0, afterBaseline: true };
    const canonical = aliasOf.get(tag);
    if (canonical) return { status: "alias", tag, canonical, count: counts.get(canonical) ?? 0 };
    const newer = newTags.get(tag);
    if (newer !== undefined) return { status: "newer", tag, count: newer };
    // 비슷한 태그 제안: 단어를 공유하는 상위 태그
    const words = tag.split(" ").filter((w) => w.length > 2);
    const suggestions: string[] = [];
    for (const row of index) {
      if (suggestions.length >= 5) break;
      if (words.length && words.every((w) => row[0].includes(w))) suggestions.push(row[0]);
    }
    return { status: "unknown", tag, suggestions };
  }

  return { entries, byId, lookup: (id) => byId.get(id), search, check, tree };
}

/** 검사 결과에 따라 자동으로 바꿀 태그 (별칭→정식, 개명→새 이름, 폐지→대체가 하나로 정해진 것) */
export function autoFix(c: TagCheck): string | undefined {
  if (c.status === "alias") return c.canonical;
  if (c.status === "renamed") return c.replacement;
  if (c.status === "retired") return c.replacement;
  return undefined;
}
