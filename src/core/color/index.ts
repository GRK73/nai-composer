// HEX → 색 태그 + 보충 문장 (명세 5.1.2)
// NAI는 HEX도, crimson 같은 색 이름 태그도 모른다. 가장 가까운 기본 색 태그를 고르고,
// 밝기·채도가 기본값과 크게 다르면 문장 레이어에 보충한다.
//   예) #760C0C → red hair + "Her hair is a deep, dark wine red."
// 거리 계산은 OKLab (사람 눈의 색 차이에 가까움).

export interface Oklch {
  L: number; // 0~1
  C: number; // 0~0.37 정도
  h: number; // 0~360
}

export function parseHex(hex: string): [number, number, number] | null {
  const m = hex.trim().replace(/^#/, "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB(0~1) → OKLab (Björn Ottosson) */
export function rgbToOklab([r, g, b]: [number, number, number]): [number, number, number] {
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function hexToOklch(hex: string): Oklch | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const [L, a, b] = rgbToOklab(rgb);
  const C = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { L, C, h };
}

export type ColorPart = "hair" | "eyes" | "item";

/** 기본 색 이름(태그 앞에 붙는 말) → 대표 색 견본들 */
const ANCHORS: Record<string, string[]> = {
  black: ["#151515", "#24222e"],
  brown: ["#4a2c17", "#6b4423", "#8b5a2b", "#a87a55"],
  blonde: ["#f5d76e", "#e8c66a", "#fff1a8", "#d4a94f"],
  yellow: ["#f2c43a", "#ffe14d"],
  red: ["#c0262c", "#8b1a1a", "#e03c31"],
  orange: ["#f08a24", "#e8742c", "#ffa64d"],
  pink: ["#f7a1c4", "#e75480", "#ffc0d0"],
  purple: ["#8e44ad", "#b19cd9", "#5b2a86"],
  blue: ["#2e6fdc", "#1c3d8f", "#5b8cff", "#8fb8ff"],
  aqua: ["#3fd0d4", "#7fe3e0", "#1fa5b0"],
  green: ["#3aa655", "#7ccf72", "#1e6b3a"],
  grey: ["#8c8c8c", "#b4b4b4", "#5e5e5e"],
  white: ["#f4f4f4", "#ffffff"],
};

/** 부위별로 쓸 수 있는 색 이름 (머리는 yellow 대신 blonde, 눈은 그 반대) */
const PART_COLORS: Record<ColorPart, string[]> = {
  hair: ["black", "brown", "blonde", "red", "orange", "pink", "purple", "blue", "aqua", "green", "grey", "white"],
  eyes: ["black", "brown", "yellow", "red", "orange", "pink", "purple", "blue", "aqua", "green", "grey"],
  item: ["black", "brown", "yellow", "red", "orange", "pink", "purple", "blue", "aqua", "green", "grey", "white"],
};

/** 문장에 쓸 진하기별 색 이름 (태그가 아니라 문장이므로 자유) */
const SHADE_NAMES: Record<string, { dark?: string; light?: string }> = {
  red: { dark: "wine red", light: "coral red" },
  blue: { dark: "navy blue", light: "sky blue" },
  green: { dark: "forest green", light: "mint green" },
  purple: { dark: "plum purple", light: "lavender" },
  pink: { dark: "rose pink", light: "pastel pink" },
  brown: { dark: "chocolate brown", light: "light brown" },
  blonde: { dark: "honey blonde", light: "platinum blonde" },
  yellow: { dark: "amber", light: "pale yellow" },
  orange: { dark: "copper", light: "peach" },
  aqua: { dark: "teal", light: "pale aqua" },
  grey: { dark: "charcoal grey", light: "silver grey" },
};

const anchorLab = new Map<string, [number, number, number][]>(
  Object.entries(ANCHORS).map(([k, hs]) => [k, hs.map((h) => rgbToOklab(parseHex(h)!))]),
);

function dist(a: [number, number, number], b: [number, number, number]): number {
  // 밝기 차이를 조금 덜 보게 한다 (같은 색의 진하기 차이는 문장이 맡음)
  return Math.hypot((a[0] - b[0]) * 0.6, a[1] - b[1], a[2] - b[2]);
}

export interface ColorMatch {
  /** 기본 색 이름 (black, red, blonde …) */
  name: string;
  /** 태그 (red hair, blue eyes, red neckerchief 의 앞부분) */
  tag: string;
  /** 문장용 수식어 + 색 이름 ("deep, dark wine red"). 기본값과 비슷하면 undefined */
  described?: string;
  oklch: Oklch;
}

function achromatic(o: Oklch, part: ColorPart): string | null {
  if (o.C >= 0.035) return null;
  if (o.L < 0.3) return "black";
  if (o.L > 0.9 && part !== "eyes") return "white";
  return "grey";
}

/** 가장 가까운 기본 색 + 차이가 크면 문장용 표현 */
export function matchColor(hex: string, part: ColorPart): ColorMatch | null {
  const o = hexToOklch(hex);
  const rgb = parseHex(hex);
  if (!o || !rgb) return null;
  const lab = rgbToOklab(rgb);
  const allowed = PART_COLORS[part];
  let name = achromatic(o, part);
  if (!name || !allowed.includes(name)) {
    let best = Infinity;
    for (const k of allowed) {
      for (const a of anchorLab.get(k)!) {
        const d = dist(lab, a);
        if (d < best) {
          best = d;
          name = k;
        }
      }
    }
  }
  const n = name!;
  const tag = part === "hair" ? `${n} hair` : part === "eyes" ? `${n} eyes` : n;
  return { name: n, tag, described: describe(o, n), oklch: o };
}

/** 대표 견본 평균과 비교해 밝기·채도가 많이 다르면 수식어를 붙인다 */
function describe(o: Oklch, name: string): string | undefined {
  if (name === "black" || name === "white") return undefined;
  const refs = anchorLab.get(name)!;
  const refL = refs.reduce((s, a) => s + a[0], 0) / refs.length;
  const refC = refs.reduce((s, a) => s + Math.hypot(a[1], a[2]), 0) / refs.length;
  const dL = o.L - refL;
  const cRatio = refC > 0.01 ? o.C / refC : 1;
  const mods: string[] = [];
  let shade: "dark" | "light" | undefined;
  // 기준값은 명세 예시(#760C0C → "deep, dark wine red")에 맞춘 시작값
  if (dL < -0.14) {
    mods.push("deep", "dark");
    shade = "dark";
  } else if (dL < -0.09) {
    mods.push("dark");
    shade = "dark";
  } else if (dL > 0.14) {
    mods.push(cRatio < 0.7 ? "pale" : "light");
    shade = "light";
  }
  if (name !== "grey") {
    if (cRatio < 0.55) mods.push("dusty");
    else if (cRatio > 1.35) mods.push("vivid");
  }
  if (!mods.length) return undefined;
  const shadeName = shade ? SHADE_NAMES[name]?.[shade] : undefined;
  // 색 이름에 이미 진하기가 들어 있으면(light brown) 같은 수식어를 빼서 "light light brown"을 막는다
  const words = shadeName ? mods.filter((m) => !shadeName.includes(m)) : mods;
  return [words.join(", "), shadeName ?? name].filter(Boolean).join(" ");
}

export type HairColorMode = "solid" | "gradient" | "streaked" | "inner";

export interface HairColorInput {
  hex: string;
  second?: { hex: string; mode: Exclude<HairColorMode, "solid"> };
}

export interface ColorResult {
  /** 태그 이름들 (태그 DB 선택지와 같은 이름) */
  tags: string[];
  /** 문장 레이어 */
  sentences: string[];
}

function article(words: string): string {
  return /^[aeiou]/i.test(words) ? "an" : "a";
}

/** 머리색 (단색·그라데이션·브릿지·이너컬러). 명세 5.1.2 5번 */
export function hairColor(input: HairColorInput, pronoun: "Her" | "His"): ColorResult | null {
  const main = matchColor(input.hex, "hair");
  if (!main) return null;
  const tags = [main.tag];
  const sentences: string[] = [];
  const mainWords = main.described ?? main.name;
  if (!input.second) {
    if (main.described) sentences.push(`${pronoun} hair is ${article(mainWords)} ${mainWords}.`);
    return { tags, sentences };
  }
  const sec = matchColor(input.second.hex, "hair");
  if (!sec) return { tags, sentences };
  const secWords = sec.described ?? sec.name;
  if (sec.tag !== main.tag) tags.push(sec.tag);
  switch (input.second.mode) {
    case "gradient":
      tags.push("gradient hair");
      sentences.push(`${pronoun} hair fades from ${mainWords} at the roots to ${secWords} at the tips.`);
      break;
    case "streaked":
      tags.push("streaked hair");
      sentences.push(`${pronoun} ${mainWords} hair has ${secWords} streaks.`);
      break;
    case "inner":
      tags.push("colored inner hair");
      sentences.push(`${pronoun} hair is ${mainWords} on the outside and ${secWords} on the inside.`);
      break;
  }
  return { tags, sentences };
}

/** 눈 색 */
export function eyeColor(hex: string, pronoun: "Her" | "His"): ColorResult | null {
  const m = matchColor(hex, "eyes");
  if (!m) return null;
  const sentences = m.described ? [`${pronoun} eyes are ${m.described}.`] : [];
  return { tags: [m.tag], sentences };
}

/** 의상 팔레트 색 → 아이템 앞에 붙는 기본 색 이름 ("red" → red neckerchief) */
export function itemColorName(hex: string): string | null {
  return matchColor(hex, "item")?.name ?? null;
}
