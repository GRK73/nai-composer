// 조립 결과 → NAI V5 Full 요청 본문 (명세 5.10.1).
// 이미지는 base64로 본문 안에 넣고, Rust가 캐시 키·multipart 파트로 바꾼다.

import type { AssembledRequest } from "../assemble/types";
import { MAX_REFERENCES, toBaseCaption } from "./references";
import { QUALITY_TAG_HINT, UC_PRESET_HINT } from "./presets";

export const V5_MODEL = "nai-diffusion-5-full";

export interface RequestBody {
  action: "generate";
  model: typeof V5_MODEL;
  input: string;
  use_new_shared_trial: true;
  parameters: Record<string, unknown>;
}

const DEFAULT_CENTER = { x: 0.5, y: 0.5 };

export function randomSeed(): number {
  // NAI 시드 범위 0 ~ 4294967295. 0은 "랜덤"이라 기록이 안 남으므로 쓰지 않는다
  return 1 + Math.floor(Math.random() * 4294967294);
}

export function buildGenerateBody(a: AssembledRequest, seed: number): RequestBody {
  const s = a.settings;
  const center = (c: { center?: { x: number; y: number } }) => c.center ?? DEFAULT_CENTER;
  const parameters: Record<string, unknown> = {
    params_version: 4,
    width: s.width,
    height: s.height,
    n_samples: 1,
    seed,
    steps: s.steps,
    scale: s.scale,
    cfg_rescale: s.cfgRescale,
    sampler: s.sampler,
    noise_schedule: s.noiseSchedule,
    deliberate_euler_ancestral_bug: false,
    prefer_brownian: true,
    legacy: false,
    legacy_uc: false,
    negative_prompt: a.uc,
    tag_hint_qt: a.qualityHint ? QUALITY_TAG_HINT : 0,
    tag_hint_uc_preset: UC_PRESET_HINT[a.ucPresetHint],
    straight_alpha: s.transparentBackground ?? false,
    v4_prompt: {
      caption: {
        base_caption: a.base,
        char_captions: a.characters.map((c) => ({ char_caption: c.prompt, centers: [center(c)] })),
      },
      use_coords: a.useCoords,
      use_order: true,
    },
    v4_negative_prompt: {
      caption: {
        base_caption: a.uc,
        char_captions: a.characters.map((c) => ({ char_caption: c.uc, centers: [center(c)] })),
      },
      legacy_uc: false,
    },
    // 웹 클라이언트가 함께 보내는 구형 필드
    characterPrompts: a.characters.map((c) => ({ prompt: c.prompt, uc: c.uc, center: center(c), enabled: true })),
  };
  if (a.references.length > MAX_REFERENCES) throw new Error(`레퍼런스는 한 요청에 최대 ${MAX_REFERENCES}장입니다.`);
  if (a.references.length) {
    if (a.references.some((ref) => !Number.isFinite(ref.strength) || ref.strength < 0 || ref.strength > 5)) {
      throw new Error("레퍼런스 강도는 0에서 5 사이여야 합니다.");
    }
    parameters.director_reference_descriptions = a.references.map((ref) => ({
      caption: { base_caption: toBaseCaption(ref.kind, ref.preferSameOutfit), char_captions: [] },
      legacy_uc: false,
    }));
    parameters.director_reference_strength_values = a.references.map((ref) => ref.strength);
    parameters.director_reference_secondary_strength_values = a.references.map(() => 0);
    parameters.director_reference_information_extracted = a.references.map(() => 1);
  }
  if (s.transparentBackground) parameters.tag_hint_transparent_background = true;
  // `image_format` 필드 이름·값은 미확인 (명세 7장 #4). PNG가 기본이라 WebP일 때만 보낸다
  if (s.imageFormat === "webp") parameters.image_format = "webp";

  return {
    action: "generate",
    model: V5_MODEL,
    input: a.base,
    use_new_shared_trial: true,
    parameters,
  };
}

/** Opus 무료 조건 (명세 5.10.4): ≤ 1,048,576픽셀 + ≤ 28 steps + 1장, 레퍼런스 비용은 별도 */
export function isOpusFree(a: AssembledRequest): boolean {
  return a.settings.width * a.settings.height <= 1_048_576 && a.settings.steps <= 28;
}
