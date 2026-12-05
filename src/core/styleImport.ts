// 그림체 가져오기 (명세 5.2)
//  - 그림체 txt: `태그 / 빈 줄 / UC / UC 전문 / 빈 줄 / 설정`
//    `\n\s*UC\s*\n`으로 나누고, 여러 줄 태그는 줄 끝 쉼표를 떼고 ", "로 잇는다. 오탈자는 고치지 않는다
//  - NAI 이미지 메타데이터 → 그림체 프리셋 초안

import type { NaiMeta } from "./metadata";
import { DEFAULT_SETTINGS, type GenSettings, type StylePreset } from "./model";

export interface ParsedStyleTxt {
  style: string;
  uc: string;
  settings: Partial<GenSettings>;
  /** 설정 줄 중 해석하지 못한 것 (원문 그대로 보여 줌) */
  unparsed: string[];
}

/** 여러 줄 태그 → 한 줄. 줄 끝 쉼표·공백을 떼고 ", "로 잇는다 */
export function joinTagLines(block: string): string {
  return block
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/,+\s*$/, "").trim())
    .filter(Boolean)
    .join(", ");
}

const SAMPLERS: [RegExp, string][] = [
  [/dpm\+\+\s*2s\s*a(ncestral)?/i, "k_dpmpp_2s_ancestral"],
  [/dpm\+\+\s*2m\s*sde/i, "k_dpmpp_2m_sde"],
  [/dpm\+\+\s*2m/i, "k_dpmpp_2m"],
  [/dpm\+\+\s*sde/i, "k_dpmpp_sde"],
  [/euler\s*a(ncestral)?\b/i, "k_euler_ancestral"],
  [/\beuler\b/i, "k_euler"],
];

export function parseSettingsLines(lines: string[]): { settings: Partial<GenSettings>; unparsed: string[] } {
  const settings: Partial<GenSettings> = {};
  const unparsed: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let used = false;
    const numAfter = (re: RegExp) => {
      const m = line.match(re);
      return m ? Number(m[1]) : undefined;
    };
    const size = line.match(/(\d{3,4})\s*[x×*]\s*(\d{3,4})/i);
    if (size) {
      settings.width = Number(size[1]);
      settings.height = Number(size[2]);
      used = true;
    }
    const steps = numAfter(/steps?\s*[:=]?\s*(\d+)/i);
    if (steps !== undefined) {
      settings.steps = steps;
      used = true;
    }
    // "Guidance Rescale 0.2" / "Rescale: 0.2" 는 rescale, 나머지 "Guidance 5" / "CFG 5" / "Scale 5" 는 scale
    const rescale = numAfter(/rescale\s*[:=]?\s*([\d.]+)/i);
    if (rescale !== undefined) {
      settings.cfgRescale = rescale;
      used = true;
    } else {
      const scale = numAfter(/(?:guidance|cfg|scale)\s*[:=]?\s*([\d.]+)/i);
      if (scale !== undefined) {
        settings.scale = scale;
        used = true;
      }
    }
    if (/sampler|euler|dpm/i.test(line)) {
      const s = SAMPLERS.find(([re]) => re.test(line));
      if (s) {
        settings.sampler = s[1];
        used = true;
      }
    }
    const sched = line.match(/\b(karras|exponential|polyexponential|native)\b/i);
    if (sched) {
      settings.noiseSchedule = sched[1].toLowerCase();
      used = true;
    }
    if (/quality/i.test(line)) {
      settings.qualityTags = !/(off|false|끔|없음|no)\b/i.test(line);
      used = true;
    }
    if (/uc\s*preset|undesired/i.test(line)) {
      settings.ucPreset = /human/i.test(line) ? "human" : /heavy|strong/i.test(line) ? "heavy" : /light/i.test(line) ? "light" : "none";
      used = true;
    }
    if (!used) unparsed.push(line);
  }
  return { settings, unparsed };
}

export function parseStyleTxt(text: string): ParsedStyleTxt {
  const t = text.replace(/\r\n/g, "\n");
  const [head, ...rest] = t.split(/\n\s*UC\s*\n/i);
  const tail = rest.join("\nUC\n");
  // UC 전문 / 빈 줄 / 설정
  const blocks = tail.split(/\n\s*\n/);
  const ucBlock = blocks.shift() ?? "";
  const settingsLines = blocks.join("\n").split("\n");
  const { settings, unparsed } = parseSettingsLines(settingsLines);
  return { style: joinTagLines(head), uc: joinTagLines(ucBlock), settings, unparsed };
}

/** 이미지 메타데이터 → 그림체 프리셋 초안. Base Prompt 전체가 들어가므로 그림체 부분만 남기도록 안내한다 */
export function presetFromMeta(meta: NaiMeta, id: string, name: string): StylePreset {
  const settings: GenSettings = {
    ...DEFAULT_SETTINGS,
    ...(meta.width && meta.height ? { width: meta.width, height: meta.height } : {}),
    ...(meta.steps !== undefined ? { steps: meta.steps } : {}),
    ...(meta.scale !== undefined ? { scale: meta.scale } : {}),
    ...(meta.cfgRescale !== undefined ? { cfgRescale: meta.cfgRescale } : {}),
    ...(meta.sampler ? { sampler: meta.sampler } : {}),
    ...(meta.noiseSchedule ? { noiseSchedule: meta.noiseSchedule } : {}),
    ...(meta.qualityToggle !== undefined ? { qualityTags: meta.qualityToggle } : {}),
  };
  return { id, name, tags: [], rawStyle: meta.prompt, uc: meta.uc, styleRefs: [], settings, sampleImages: [], sourceModel: meta.sourceModel };
}

export function presetFromTxt(parsed: ParsedStyleTxt, id: string, name: string): StylePreset {
  return {
    id,
    name,
    tags: [],
    rawStyle: parsed.style,
    uc: parsed.uc,
    styleRefs: [],
    settings: { ...DEFAULT_SETTINGS, ...parsed.settings },
    sampleImages: [],
  };
}
