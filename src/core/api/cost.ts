import type { AssembledRequest } from "../assemble/types";
import { isOpusFree } from "./request";
import { REFERENCE_ANLAS } from "./references";

export function hasOpusAllowance(account: {
  active: boolean;
  tier: number;
  opusUsage: { percent: number; purchasedPercent?: number; isNegative?: boolean } | null;
} | null): boolean {
  const usage = account?.opusUsage;
  return !!account?.active && account.tier >= 3 && !!usage && !usage.isNegative &&
    usage.percent + (usage.purchasedPercent ?? 0) > 0;
}

// V5 Full 텍스트 생성 계수. NovelAI 웹 계산을 대조한 novelai-bridge 문서 (2026-11-25).
// https://github.com/RhNu/novelai-bridge/blob/main/docs/anlas-pricing.md
export function estimateCost(request: AssembledRequest, opusAllowance: boolean) {
  const { width, height, steps } = request.settings;
  const canvas = width * height;
  const base = Math.ceil(canvas * (2.951823174884865e-6 + 5.753298233447344e-7 * steps));
  const reference = request.references.length * REFERENCE_ANLAS;
  const paid = Math.max(2, Math.ceil(base * 1.5)) + reference;
  return { paid, estimated: opusAllowance && isOpusFree(request) ? reference : paid };
}
