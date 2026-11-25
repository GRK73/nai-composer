// NAI 웹 클라이언트가 붙이는 프리셋 문자열.
// 서버는 tag_hint_* 값만 받고, 문자열은 클라이언트가 직접 붙인다 (novelai-api-generation 스킬 A-4).
// 값 출처: caru-ini/novelai-sdk (MIT) src/novelai/constants/negative_prompts.py, converter.py (V5 항목).
// 커뮤니티 전사본이므로 첫 생성 결과의 메타데이터로 다시 확인한다 (BUILD_PLAN 0장 #2).

import type { GenSettings } from "../model";

export const V5_QUALITY_TAGS = "very aesthetic, masterpiece, no text";
export const QUALITY_TAG_HINT = 1;

export const V5_UC_PRESETS: Record<Exclude<GenSettings["ucPreset"], "none">, string> = {
  heavy:
    "lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page",
  light:
    "lowres, bad hands, bad anatomy, artistic error, sepia, white haze, worst quality, very displeasing, jpeg artifacts, 0::ai-generated::",
  human:
    "lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page, @_@, mismatched pupils, glowing eyes, bad anatomy",
};

/** tag_hint_uc_preset 값: none 0 · heavy(strong) 2 · light 3 · human 4 */
export const UC_PRESET_HINT: Record<GenSettings["ucPreset"], number> = {
  none: 0,
  heavy: 2,
  light: 3,
  human: 4,
};

/** 크기 프리셋 (명세 5.10.4). normal = Opus 무료 조건 안 */
export const SIZE_PRESETS = {
  normal: [
    [832, 1216],
    [1216, 832],
    [768, 1344],
    [1344, 768],
    [1024, 1024],
  ],
  large: [
    [1024, 1536],
    [1536, 1024],
    [960, 1664],
    [1664, 960],
    [1472, 1472],
  ],
} as const;

export const OPUS_FREE_MAX_PIXELS = 1_048_576;
export const OPUS_FREE_MAX_STEPS = 28;
export const V5_FULL_TOKEN_LIMIT = 1471;
export const REFERENCE_ANLAS_EACH = 5;
