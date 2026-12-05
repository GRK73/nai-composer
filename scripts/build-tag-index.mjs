// 태그 데이터 빌드 (명세 4.1·4.2)
//
// 입력
//   src/data/tag-source.json                       V5 기준 스냅샷 날짜 (baseline)
//   refs/HDiffusion__historical-danbooru-tag-counts/danbooru-YYYY-MM-DD.csv   태그,타입,사용량,"별칭" (Apache-2.0)
//   src/data/tags/*.txt                            직접 고른 선택지 (한글 이름·별칭·메타데이터)
//     옵션 interaction = 2인 장면에서 source#/target#/mutual# 역할을 줄 수 있는 행위
//   src/data/tag-replacements.json                 NAI 개명·Danbooru 폐지 대체표
// 출력
//   src/data/generated/tag-index.json      일반 태그 색인 (기준일). 기준일 뒤에 바뀐 새 이름은 별칭으로 붙음
//   src/data/generated/post-baseline.json  기준일 뒤 개명(새 이름 → V5 이름)·새로 생긴 태그
//   src/data/generated/artist-index.json   작가 태그 색인 (그림체 프리셋 자동완성, M2)
//   src/data/generated/tagdb.json          선택지 TagEntry 목록
//
// 실행: npm run tags      (선택지에 기준일 스냅샷의 정식 태그가 아닌 것이 있으면 실패)
//
// 왜 기준일인가: V5는 NAI가 가진 특정 시점의 데이터로 학습했다. 그 뒤 Danbooru가 바꾼 이름
// (예: 2026-07 말 china dress → qipao)은 모델이 모를 수 있다. 그래서 내보내는 이름은 기준일을 따르고,
// 더 새 스냅샷은 사용자가 새 이름을 입력해도 알아듣게 하는 데만 쓴다. (BUILD_PLAN 0장 #12)

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getChoseong } from "es-hangul";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HD_DIR = join(ROOT, "refs/HDiffusion__historical-danbooru-tag-counts");
const HD_URL = "https://huggingface.co/datasets/HDiffusion/historical-danbooru-tag-counts/resolve/main";
const SOURCE_CONFIG = JSON.parse(readFileSync(join(ROOT, "src/data/tag-source.json"), "utf8"));
const BASELINE_FILE = `danbooru-${SOURCE_CONFIG.baseline}.csv`;
const BASELINE_CSV = join(HD_DIR, BASELINE_FILE);
/** 기준일보다 새 스냅샷 중 가장 최근 것 (없으면 null) */
function latestCsv() {
  const snaps = readdirSync(HD_DIR).filter((f) => /^danbooru-\d{4}-\d{2}-\d{2}\.csv$/.test(f) && f > BASELINE_FILE).sort();
  return snaps.length ? snaps.at(-1) : null;
}
try {
  readFileSync(BASELINE_CSV, { flag: "r" }).length;
} catch {
  console.error(`기준 스냅샷이 없습니다: ${BASELINE_CSV}\n받기: ${HD_URL}/${BASELINE_FILE}`);
  process.exit(1);
}
const LATEST_FILE = latestCsv();
const SRC_DIR = join(ROOT, "src/data/tags");
const OUT_DIR = join(ROOT, "src/data/generated");
const REPLACEMENTS = JSON.parse(readFileSync(join(ROOT, "src/data/tag-replacements.json"), "utf8"));

// NAI가 이름을 바꾼 태그의 새 이름(peace sign 등)은 Danbooru 목록에 없어도 정상
const RENAMED_TARGETS = new Set(Object.values(REPLACEMENTS.renamed));

const INDEX_MIN_COUNT = 100; // 색인에 넣는 최소 사용량
const ARTIST_MIN_COUNT = 50; // V5에서 시험된 작가 중에도 게시물이 적은 이름이 있다 (karameru 64건)
const WEAK_COUNT = 1000; // 명세 4.2: 1,000건 미만은 기본 숨김

// NovelAI 전용 태그 (Danbooru 목록에 없지만 정상). novelai-prompt-builder-v5 스킬 표 기준
const NAI_TAGS = new Set([
  "low complexity", "medium complexity", "high complexity", "ultra complexity",
  "depthness", "attractive male", "has alpha", "alpha transparency", "transparent background",
  "fake transparency", "meta:novel era", "meta:golden era", "visual novel art", "visual novel bg",
  "visual novel cg", "visual novel chibi", "visual novel sprite", "location", "text", "english text",
  "japanese text", "chinese text", "screentone", "very aesthetic", "masterpiece", "best quality",
  "amazing quality", "great quality", "no text", "girl", "boy", "other",
]);

/** Danbooru 표기(밑줄) → NAI 표기(공백). 이모티콘(^_^, o_o)은 그대로 */
export function normalizeTag(t) {
  return /[a-z]{2,}/i.test(t) ? t.replace(/_/g, " ") : t;
}

function parseCsvLine(line) {
  // 태그,타입,사용량,"별칭1,별칭2"   (별칭이 하나면 따옴표 없이 옴: white_hair,0,703094,whitehair)
  const m = line.match(/^(.*?),(\d+),(\d+)(?:,(?:"(.*)"|([^"]*)))?\s*$/);
  if (!m) return null;
  const aliasField = m[4] ?? m[5] ?? "";
  // "/lh" 같은 Danbooru 검색 단축어는 별칭에서 뺀다
  const aliases = aliasField.split(",").filter((a) => a && !a.startsWith("/"));
  return { tag: m[1], type: Number(m[2]), count: Number(m[3]), aliases };
}

function loadCsv(path) {
  const general = new Map(); // tag → {count, aliases}
  const artists = [];
  const aliasOf = new Map(); // alias → tag
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const r = parseCsvLine(line);
    if (!r) continue;
    const tag = normalizeTag(r.tag);
    const aliases = r.aliases.map(normalizeTag);
    if (r.type === 0 || r.type === 5) {
      general.set(tag, { count: r.count, aliases, meta: r.type === 5 });
      for (const a of aliases) if (!aliasOf.has(a)) aliasOf.set(a, tag);
    } else if (r.type === 1 && r.count >= ARTIST_MIN_COUNT) {
      artists.push([tag, r.count]);
    }
  }
  return { general, artists, aliasOf };
}

const CATEGORY_DEFAULTS = {
  appearance: { identity: "mid", facing: "any", regions: [], colorable: false, leakProne: false },
  body: { identity: "high", facing: "any", regions: ["wholeBody"], colorable: false, leakProne: false },
  outfit: { identity: "low", facing: "any", regions: [], colorable: true, leakProne: false },
  pose: { identity: "low", facing: "any", regions: ["wholeBody"], colorable: false, leakProne: false },
  camera: { identity: "low", facing: "any", regions: [], colorable: false, leakProne: false },
  expression: { identity: "low", facing: "front", regions: ["face"], colorable: false, leakProne: false },
  scene: { identity: "low", facing: "any", regions: [], colorable: false, leakProne: false },
  action: { identity: "low", facing: "any", regions: [], colorable: false, leakProne: false },
  style: { identity: "low", facing: "any", regions: [], colorable: false, leakProne: false },
  text: { identity: "low", facing: "any", regions: [], colorable: false, leakProne: false },
};

/** "key=value key2=a,b r18 exclusive leak" → 객체 */
function parseOpts(s) {
  const o = {};
  for (const tok of (s ?? "").trim().split(/\s+/).filter(Boolean)) {
    const eq = tok.indexOf("=");
    if (eq < 0) {
      if (tok === "r18") o.rating = "r18";
      else if (tok === "exclusive") o.exclusive = true;
      else if (tok === "leak") o.leakProne = true;
      else if (tok === "nocolor") o.colorable = false;
      else if (tok === "color") o.colorable = true;
      else if (tok === "interaction") o.interaction = true;
      else throw new Error(`모르는 옵션: ${tok}`);
      continue;
    }
    const k = tok.slice(0, eq);
    const v = tok.slice(eq + 1).replace(/_/g, " ");
    if (k === "regions") o.regions = v.split(",").map((x) => x.trim().replace(/ /g, ""));
    else if (k === "conflicts") o.conflictTags = v.split(";").map((x) => x.trim());
    else if (k === "implies") o.impliesTags = v.split(";").map((x) => x.trim());
    else if (["identity", "facing", "group"].includes(k)) o[k] = v;
    else throw new Error(`모르는 옵션 키: ${k}`);
  }
  return o;
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/**
 * 기준일 뒤에 생긴 변화.
 *  renamedAfter: 새 이름 → 기준일 이름 (예: qipao → china dress). 입력은 받되 내보낼 땐 기준일 이름
 *  newTags: 기준일에 없던 태그 (사용량 1,000+). 모델이 모를 수 있어 경고
 */
function computePostBaseline(base, latest) {
  const renamedAfter = {};
  const newTags = [];
  if (!latest) return { renamedAfter, newTags };
  for (const [tag] of latest.general) {
    if (base.general.has(tag)) continue;
    const old = base.aliasOf.get(tag);
    if (old && base.general.has(old)) renamedAfter[tag] = old;
  }
  for (const [old] of base.general) {
    if (latest.general.has(old)) continue;
    const now = latest.aliasOf.get(old);
    if (now && !base.general.has(now)) renamedAfter[now] = old;
  }
  for (const [tag, v] of latest.general) {
    if (v.count >= WEAK_COUNT && !base.general.has(tag) && !base.aliasOf.has(tag) && !renamedAfter[tag]) newTags.push([tag, v.count]);
  }
  newTags.sort((a, b) => b[1] - a[1]);
  return { renamedAfter, newTags };
}

function buildEntries(csv, post) {
  const entries = [];
  const problems = [];
  for (const file of readdirSync(SRC_DIR).filter((f) => f.endsWith(".txt")).sort()) {
    let category = null;
    let sub = null;
    let subOpts = {};
    const lines = readFileSync(join(SRC_DIR, file), "utf8").split(/\r?\n/);
    lines.forEach((raw, i) => {
      const line = raw.trim();
      const where = `${file}:${i + 1}`;
      if (!line || line.startsWith("//")) return;
      if (line.startsWith("@category ")) {
        category = line.slice(10).trim();
        if (!CATEGORY_DEFAULTS[category]) throw new Error(`${where} 모르는 분류 ${category}`);
        return;
      }
      if (line.startsWith("## ")) {
        const [name, ...rest] = line.slice(3).split("|");
        sub = name.trim();
        subOpts = parseOpts(rest.join(" "));
        return;
      }
      if (!category || !sub) throw new Error(`${where} 분류·하위 분류 머리줄이 먼저 필요합니다`);
      const [tagRaw, ko, aliasRaw, optRaw] = line.split("|").map((x) => x?.trim());
      if (!tagRaw || !ko) throw new Error(`${where} "태그 | 한글 이름" 형식이 아닙니다`);
      const tag = tagRaw;
      const opts = { ...subOpts, ...parseOpts(optRaw) };

      // 검사: Danbooru에 있는가 / 별칭이면 정식으로 / 개명·폐지면 실패
      let count = csv.general.get(tag)?.count;
      if (REPLACEMENTS.renamed[tag]) problems.push(`${where} NAI 개명 태그: ${tag} → ${REPLACEMENTS.renamed[tag]}`);
      if (REPLACEMENTS.retired[tag]) problems.push(`${where} 폐지 태그: ${tag} (${REPLACEMENTS.retired[tag]})`);
      if (count === undefined) {
        if (post.renamedAfter[tag]) problems.push(`${where} V5 기준일 뒤에 생긴 이름: ${tag} → ${post.renamedAfter[tag]}를 쓰세요`);
        else if (csv.aliasOf.has(tag) && !RENAMED_TARGETS.has(tag)) problems.push(`${where} 별칭입니다: ${tag} → ${csv.aliasOf.get(tag)}`);
        else if (!NAI_TAGS.has(tag) && !RENAMED_TARGETS.has(tag)) problems.push(`${where} Danbooru에 없는 태그: ${tag}`);
        count = 0;
      }
      const d = CATEGORY_DEFAULTS[category];
      const userAliases = (aliasRaw ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const newerNames = Object.entries(post.renamedAfter).filter(([, old]) => old === tag).map(([n]) => n);
      const dbAliases = [...(csv.general.get(tag)?.aliases ?? []), ...newerNames];
      entries.push({
        id: `${category}.${slug(tag)}`,
        tag,
        nameKo: ko,
        aliases: [...new Set([...userAliases, ...dbAliases])],
        chosung: getChoseong(ko.replace(/\s+/g, "")),
        category,
        subcategory: sub,
        rating: opts.rating ?? "all",
        ...(opts.group ? { group: opts.group } : {}),
        postCount: count,
        regions: opts.regions ?? d.regions,
        facing: opts.facing ?? d.facing,
        identity: opts.identity ?? d.identity,
        leakProne: opts.leakProne ?? d.leakProne,
        colorable: opts.colorable ?? d.colorable,
        conflicts: [],
        _conflictTags: opts.conflictTags ?? [],
        ...(opts.impliesTags ? { implies: opts.impliesTags } : {}),
        exclusive: !!opts.exclusive,
        ...(opts.interaction ? { interaction: true } : {}),
        order: entries.length, // 선택지 파일 순서 = 프롬프트 안 순서 (머리 길이 → 스타일 → 앞머리 → 색 …)
        weak: count > 0 && count < WEAK_COUNT && !NAI_TAGS.has(tag),
      });
    });
  }
  // 충돌을 태그 이름 → id로
  const byTag = new Map();
  for (const e of entries) {
    if (!byTag.has(e.tag)) byTag.set(e.tag, []);
    byTag.get(e.tag).push(e.id);
  }
  const seen = new Set();
  for (const e of entries) {
    if (seen.has(e.id)) problems.push(`id 중복: ${e.id}`);
    seen.add(e.id);
    for (const t of e._conflictTags) {
      const ids = byTag.get(t);
      if (!ids) problems.push(`${e.id} 충돌 대상 태그가 선택지에 없음: ${t}`);
      else e.conflicts.push(...ids);
    }
    delete e._conflictTags;
  }
  return { entries, problems };
}

function main() {
  const csv = loadCsv(BASELINE_CSV);
  const latest = LATEST_FILE ? loadCsv(join(HD_DIR, LATEST_FILE)) : null;
  const post = computePostBaseline(csv, latest);
  mkdirSync(OUT_DIR, { recursive: true });

  // 기준일 뒤 새 이름은 기준일 태그의 별칭으로 붙인다 (검색·검사기가 알아듣게)
  const newerOf = new Map();
  for (const [n, old] of Object.entries(post.renamedAfter)) {
    if (!newerOf.has(old)) newerOf.set(old, []);
    newerOf.get(old).push(n);
  }
  const index = [...csv.general.entries()]
    .filter(([, v]) => v.count >= INDEX_MIN_COUNT)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([tag, v]) => {
      const aliases = [...new Set([...v.aliases, ...(newerOf.get(tag) ?? [])])];
      return aliases.length ? [tag, v.count, aliases.join(",")] : [tag, v.count];
    });
  writeFileSync(join(OUT_DIR, "tag-index.json"), JSON.stringify(index));
  writeFileSync(join(OUT_DIR, "post-baseline.json"), JSON.stringify({ baseline: SOURCE_CONFIG.baseline, latest: LATEST_FILE, ...post }));
  csv.artists.sort((a, b) => b[1] - a[1]);
  writeFileSync(join(OUT_DIR, "artist-index.json"), JSON.stringify(csv.artists));

  const { entries, problems } = buildEntries(csv, post);
  writeFileSync(join(OUT_DIR, "tagdb.json"), JSON.stringify(entries, null, 1));

  const byCat = {};
  for (const e of entries) byCat[e.category] = (byCat[e.category] ?? 0) + 1;
  const weak = entries.filter((e) => e.weak).map((e) => `${e.tag}(${e.postCount})`);
  const label = `HDiffusion ${BASELINE_FILE} (V5 기준일)`;
  writeFileSync(
    join(OUT_DIR, "source.json"),
    JSON.stringify({ source: label, baseline: SOURCE_CONFIG.baseline, latest: LATEST_FILE }, null, 1),
  );
  console.log(`원천: ${label}${LATEST_FILE ? ` · 이후 변화 비교: ${LATEST_FILE}` : ""}`);
  console.log(`기준일 뒤 개명 ${Object.keys(post.renamedAfter).length}개 (별칭 처리), 새 태그(1,000+) ${post.newTags.length}개 (경고)`);
  console.log(`색인: 일반 ${index.length}개 (≥${INDEX_MIN_COUNT}), 작가 ${csv.artists.length}개`);
  console.log(`선택지: ${entries.length}개`, byCat);
  if (weak.length) console.log(`약한 태그(<${WEAK_COUNT}, 기본 숨김) ${weak.length}개: ${weak.join(", ")}`);
  if (problems.length) {
    console.error(`\n문제 ${problems.length}건:\n  ` + problems.join("\n  "));
    process.exit(1);
  }
}

main();
