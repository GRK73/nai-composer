import type { ReferenceKind } from "../model";

export const MAX_REFERENCES = 16;
export const REFERENCE_ANLAS = 5;
export const REFERENCE_KINDS: Record<ReferenceKind, string> = {
  character: "캐릭터",
  "character&style": "캐릭터 + 그림체",
  style: "그림체",
  costume: "의상",
};

export function effectiveSameOutfit(kind: ReferenceKind, preference?: boolean): boolean | undefined {
  if (kind === "character") return preference ?? false;
  if (kind === "character&style") return preference ?? true;
  return undefined;
}

export function toBaseCaption(kind: ReferenceKind, preference?: boolean): string {
  if (kind === "character" && preference === true) return "character_mainoutfit";
  if (kind === "character&style" && preference === false) return "character&style_anyoutfit";
  return kind;
}

export function parseBaseCaption(caption: unknown): { kind: ReferenceKind; preferSameOutfit?: boolean } {
  switch (caption) {
    case "character_mainoutfit": return { kind: "character", preferSameOutfit: true };
    case "character&style_anyoutfit": return { kind: "character&style", preferSameOutfit: false };
    case "character&style":
    case "style":
    case "costume": return { kind: caption };
    default: return { kind: "character" };
  }
}

const PIXEL_LIMIT = 1024 ** 2;
const AXIS_STEP = 64;

/** SDStudio의 V5 버킷 표를 명세의 64픽셀 간격과 면적 상한으로 재현한다. */
export const REFERENCE_BUCKETS: readonly (readonly [number, number])[] = [
  ...Array.from({ length: 48 }, (_, i) => {
    const height = 4096 - i * AXIS_STEP;
    return [Math.floor(PIXEL_LIMIT / height / AXIS_STEP) * AXIS_STEP, height] as const;
  }),
  [1024, 1024],
  ...Array.from({ length: 48 }, (_, i) => {
    const width = 1088 + i * AXIS_STEP;
    return [width, Math.floor(PIXEL_LIMIT / width / AXIS_STEP) * AXIS_STEP] as const;
  }),
];

export function planReferenceCrop(sourceWidth: number, sourceHeight: number) {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth < 1 || sourceHeight < 1) {
    throw new Error("레퍼런스 이미지 크기가 올바르지 않습니다.");
  }
  const logRatio = Math.log(sourceWidth / sourceHeight);
  const distance = ([w, h]: readonly [number, number]) => Math.abs(logRatio - Math.log(w / h));
  const [width, height] = REFERENCE_BUCKETS.reduce((best, bucket) => distance(bucket) < distance(best) ? bucket : best);
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const resizedWidth = Math.max(width, Math.round(sourceWidth * scale));
  const resizedHeight = Math.max(height, Math.round(sourceHeight * scale));
  const left = Math.floor((resizedWidth - width) / 2);
  const top = Math.floor((resizedHeight - height) / 2);
  return { width, height, resizedWidth, resizedHeight, left, top };
}
