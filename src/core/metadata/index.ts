// NovelAI 이미지 메타데이터 읽기 (명세 5.2·5.10.5, CLAUDE.md 5.2)
//  PNG: tEXt/zTXt/iTXt 청크(Comment JSON, Source = 모델명) → 없으면 알파 채널 stealth(`stealth_pngcomp`, gzip)
//  WebP: RIFF EXIF 청크 → UserComment JSON
//
// 출처: shiza2xx/nai-prompt-studio (MIT) src/image-metadata.ts 를 옮겨 왔다.
//  - 바이트 파싱(청크·EXIF·stealth 비트)은 원본 그대로, 결과 정규화(toNaiMeta)는 이 앱의 필드(시드·설정·원본 모델)에 맞게 새로 씀
//  - 픽셀 디코딩(알파 채널 읽기)은 브라우저가 필요해서 src/lib/imageMetadata.ts로 분리
// Copyright (c) 2026 shiza2xx — MIT License (전문: THIRD_PARTY_NOTICES.md)

import { parseBaseCaption } from "../api/references";

export interface PngTextChunk {
  type: "tEXt" | "zTXt" | "iTXt";
  keyword: string;
  text?: string;
  compressed?: Uint8Array;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const RIFF = new TextEncoder().encode("RIFF");
const WEBP = new TextEncoder().encode("WEBP");
const STEALTH_MAGIC = new TextEncoder().encode("stealth_pngcomp");
const textDecoder = new TextDecoder();

export class ImageMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageMetadataError";
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && equalBytes(bytes.slice(0, 8), PNG_SIGNATURE);
}

export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && equalBytes(bytes.slice(0, 4), RIFF) && equalBytes(bytes.slice(8, 12), WEBP);
}

function readZeroTerminated(data: Uint8Array, offset: number): { value: string; next: number } {
  const end = data.indexOf(0, offset);
  if (end < 0) throw new ImageMetadataError("PNG 텍스트 메타데이터가 깨져 있습니다.");
  return { value: textDecoder.decode(data.slice(offset, end)), next: end + 1 };
}

export function parsePngTextChunks(bytes: Uint8Array): PngTextChunk[] {
  if (!isPng(bytes)) throw new ImageMetadataError("NovelAI에서 받은 PNG를 골라 주세요.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngTextChunk[] = [];
  let offset = 8;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new ImageMetadataError("PNG가 잘렸거나 깨져 있습니다.");
    const length = view.getUint32(offset, false);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) throw new ImageMetadataError("PNG가 잘렸거나 깨져 있습니다.");
    const type = textDecoder.decode(bytes.slice(offset + 4, dataStart));
    const data = bytes.slice(dataStart, dataEnd);
    if (type === "tEXt") {
      const item = readZeroTerminated(data, 0);
      chunks.push({ type, keyword: item.value, text: textDecoder.decode(data.slice(item.next)) });
    } else if (type === "zTXt") {
      const item = readZeroTerminated(data, 0);
      if (item.next >= data.length || data[item.next] !== 0) throw new ImageMetadataError("PNG 텍스트 메타데이터가 깨져 있습니다.");
      chunks.push({ type, keyword: item.value, compressed: data.slice(item.next + 1) });
    } else if (type === "iTXt") {
      const keyword = readZeroTerminated(data, 0);
      if (keyword.next + 2 > data.length) throw new ImageMetadataError("PNG 텍스트 메타데이터가 깨져 있습니다.");
      const compressed = data[keyword.next] === 1;
      const language = readZeroTerminated(data, keyword.next + 2);
      const translated = readZeroTerminated(data, language.next);
      const payload = data.slice(translated.next);
      chunks.push({ type, keyword: keyword.value, ...(compressed ? { compressed: payload } : { text: textDecoder.decode(payload) }) });
    }
    offset = dataEnd + 4;
    if (type === "IEND") break;
  }
  return chunks;
}

type ByteOrder = "little" | "big";
interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number;
}

const webpError = (message = "WebP가 잘렸거나 깨져 있습니다.") => new ImageMetadataError(message);

function readTiffUint16(view: DataView, offset: number, order: ByteOrder): number {
  if (offset < 0 || offset + 2 > view.byteLength) throw webpError("WebP EXIF가 깨져 있습니다.");
  return view.getUint16(offset, order === "little");
}

function readTiffUint32(view: DataView, offset: number, order: ByteOrder): number {
  if (offset < 0 || offset + 4 > view.byteLength) throw webpError("WebP EXIF가 깨져 있습니다.");
  return view.getUint32(offset, order === "little");
}

function parseIfd(view: DataView, offset: number, order: ByteOrder): TiffEntry[] {
  const count = readTiffUint16(view, offset, order);
  const entriesStart = offset + 2;
  const entriesEnd = entriesStart + count * 12;
  if (!Number.isSafeInteger(entriesEnd) || entriesEnd + 4 > view.byteLength) throw webpError("WebP EXIF가 깨져 있습니다.");
  const entries: TiffEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    const entry = entriesStart + index * 12;
    entries.push({ tag: readTiffUint16(view, entry, order), type: readTiffUint16(view, entry + 2, order), count: readTiffUint32(view, entry + 4, order), valueOffset: entry + 8 });
  }
  return entries;
}

function tiffEntryData(bytes: Uint8Array, view: DataView, entry: TiffEntry, order: ByteOrder, requiredType: number): Uint8Array {
  if (entry.type !== requiredType || !entry.count) throw webpError("WebP EXIF 형식이 맞지 않습니다.");
  const sizes: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 };
  const unit = sizes[entry.type];
  if (!unit || entry.count > Math.floor(Number.MAX_SAFE_INTEGER / unit)) throw webpError("WebP EXIF 형식이 맞지 않습니다.");
  const length = entry.count * unit;
  const start = length <= 4 ? entry.valueOffset : readTiffUint32(view, entry.valueOffset, order);
  if (start + length > bytes.length || start < 0) throw webpError("WebP EXIF가 깨져 있습니다.");
  return bytes.slice(start, start + length);
}

const trimTerminalNul = (value: string) => value.replace(/\0+$/, "");

function decodeUtf16(bytes: Uint8Array, fallbackOrder: ByteOrder): string {
  if (bytes.length % 2) throw webpError("WebP EXIF UserComment가 깨져 있습니다.");
  const hasLittleBom = bytes[0] === 0xff && bytes[1] === 0xfe;
  const hasBigBom = bytes[0] === 0xfe && bytes[1] === 0xff;
  const order = hasLittleBom ? "utf-16le" : hasBigBom ? "utf-16be" : fallbackOrder === "little" ? "utf-16le" : "utf-16be";
  return trimTerminalNul(new TextDecoder(order).decode(bytes.slice(hasLittleBom || hasBigBom ? 2 : 0)));
}

function decodeExifUserComment(data: Uint8Array, order: ByteOrder): string {
  if (data.length < 8) throw webpError("WebP EXIF UserComment가 깨져 있습니다.");
  const marker = new TextDecoder("ascii").decode(data.slice(0, 8));
  const body = data.slice(8);
  if (marker === "ASCII\0\0\0") return trimTerminalNul(textDecoder.decode(body));
  if (marker === "UNICODE\0") return decodeUtf16(body, order);
  if (marker === "JIS\0\0\0\0") return trimTerminalNul(new TextDecoder("shift_jis").decode(body));
  if (marker === "\0\0\0\0\0\0\0\0") return trimTerminalNul(textDecoder.decode(body));
  throw webpError("지원하지 않는 WebP EXIF UserComment 인코딩입니다.");
}

function parseExifUserComment(exif: Uint8Array): string | null {
  if (exif.length < 8) throw webpError("WebP EXIF가 깨져 있습니다.");
  const byteOrder = exif[0] === 0x49 && exif[1] === 0x49 ? "little" : exif[0] === 0x4d && exif[1] === 0x4d ? "big" : null;
  if (!byteOrder) throw webpError("WebP EXIF 바이트 순서가 잘못됐습니다.");
  const view = new DataView(exif.buffer, exif.byteOffset, exif.byteLength);
  if (readTiffUint16(view, 2, byteOrder) !== 42) throw webpError("WebP EXIF 형식이 맞지 않습니다.");
  const ifd0 = parseIfd(view, readTiffUint32(view, 4, byteOrder), byteOrder);
  const pointer = ifd0.find((entry) => entry.tag === 0x8769);
  if (!pointer) return null;
  if (pointer.type !== 4 || pointer.count !== 1) throw webpError("WebP EXIF 형식이 맞지 않습니다.");
  const exifIfdOffset = readTiffUint32(view, pointer.valueOffset, byteOrder);
  const comment = parseIfd(view, exifIfdOffset, byteOrder).find((entry) => entry.tag === 0x9286);
  return comment ? decodeExifUserComment(tiffEntryData(exif, view, comment, byteOrder, 7), byteOrder) : null;
}

/** RIFF/WEBP 안의 EXIF UserComment JSON 문자열 */
export function parseWebpExifUserComment(bytes: Uint8Array): string | null {
  if (!isWebp(bytes)) throw new ImageMetadataError("NovelAI에서 받은 PNG나 WebP를 골라 주세요.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boundary = 8 + view.getUint32(4, true);
  if (boundary < 12 || boundary > bytes.length) throw webpError();
  let offset = 12;
  let comment: string | null = null;
  while (offset < boundary) {
    if (offset + 8 > boundary) throw webpError();
    const length = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const paddedEnd = dataEnd + (length % 2);
    if (!Number.isSafeInteger(paddedEnd) || paddedEnd > boundary) throw webpError();
    if (textDecoder.decode(bytes.slice(offset, offset + 4)) === "EXIF") {
      const value = parseExifUserComment(bytes.slice(dataStart, dataEnd));
      if (value !== null) comment = value;
    }
    offset = paddedEnd;
  }
  return comment;
}

/** 알파 채널(열 우선 순서) 최하위 비트에 숨긴 데이터. 없으면 null */
export function decodeStealthPayload(alpha: Uint8Array): Uint8Array | null {
  const headerBits = (STEALTH_MAGIC.length + 4) * 8;
  if (alpha.length < headerBits) return null;
  const readByte = (start: number): number => {
    let value = 0;
    for (let bit = 0; bit < 8; bit += 1) value = (value << 1) | (alpha[start + bit] & 1);
    return value;
  };
  const prefix = new Uint8Array(STEALTH_MAGIC.length);
  for (let index = 0; index < prefix.length; index += 1) prefix[index] = readByte(index * 8);
  if (!equalBytes(prefix, STEALTH_MAGIC)) return null;
  let bitLength = 0;
  for (let index = 0; index < 4; index += 1) bitLength = bitLength * 256 + readByte((STEALTH_MAGIC.length + index) * 8);
  if (!Number.isSafeInteger(bitLength) || bitLength < 8 || bitLength % 8 || headerBits + bitLength > alpha.length) {
    throw new ImageMetadataError("이미지에 숨은 NovelAI 메타데이터가 깨져 있습니다.");
  }
  const payload = new Uint8Array(bitLength / 8);
  for (let index = 0; index < payload.length; index += 1) payload[index] = readByte(headerBits + index * 8);
  return payload;
}

export async function decompress(data: Uint8Array, format: "gzip" | "deflate"): Promise<string> {
  if (typeof DecompressionStream === "undefined") throw new ImageMetadataError("이 환경에서는 메타데이터 압축을 풀 수 없습니다.");
  try {
    const body = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream(format));
    return textDecoder.decode(await new Response(stream).arrayBuffer());
  } catch {
    throw new ImageMetadataError("이미지에 숨은 NovelAI 메타데이터가 깨져 있습니다.");
  }
}

export function parseMetadataJson(value: string): Record<string, unknown> {
  try {
    let parsed: unknown = JSON.parse(value);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not object");
    const outer = parsed as Record<string, unknown>;
    if (typeof outer.Comment === "string") {
      const comment = JSON.parse(outer.Comment);
      if (comment && typeof comment === "object" && !Array.isArray(comment)) return { ...outer, ...(comment as Record<string, unknown>) };
    }
    return outer;
  } catch {
    throw new ImageMetadataError("이미지 메타데이터가 NovelAI JSON 형식이 아닙니다.");
  }
}

// ── 이 앱용 정규화 ─────────────────────────────────────────────

export interface NaiMeta {
  /** Base Prompt (v4_prompt.caption.base_caption 또는 prompt) */
  prompt: string;
  uc: string;
  characters: { prompt: string; uc: string; center?: { x: number; y: number } }[];
  seed?: number;
  steps?: number;
  scale?: number;
  cfgRescale?: number;
  sampler?: string;
  noiseSchedule?: string;
  width?: number;
  height?: number;
  /** 생성 모델 이름 (PNG "Source" 청크, 예: "NovelAI Diffusion V4.5 ...") */
  sourceModel?: string;
  referenceCaptions?: ReturnType<typeof parseBaseCaption>[];
  /** Quality Tags를 켰는가 (tag_hint_qt / qualityToggle) */
  qualityToggle?: boolean;
  /** 원본 JSON (디버그·보관용) */
  raw: Record<string, unknown>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

function captions(v: unknown): { base: string; chars: { text: string; center?: { x: number; y: number } }[] } {
  const cap = rec(rec(v).caption);
  const chars = Array.isArray(cap.char_captions)
    ? cap.char_captions.map((c) => {
        const r = rec(c);
        const center = Array.isArray(r.centers) ? rec(r.centers[0]) : {};
        const x = num(center.x), y = num(center.y);
        return { text: str(r.char_caption), ...(x !== undefined && y !== undefined ? { center: { x, y } } : {}) };
      })
    : [];
  return { base: str(cap.base_caption), chars };
}

export function toNaiMeta(raw: Record<string, unknown>, textChunks: Record<string, string> = {}): NaiMeta {
  const params = rec(raw.parameters);
  const s = Object.keys(params).length ? params : raw;
  const pos = captions(s.v4_prompt ?? raw.v4_prompt);
  const neg = captions(s.v4_negative_prompt ?? raw.v4_negative_prompt);
  const n = Math.max(pos.chars.length, neg.chars.length);
  const characters = Array.from({ length: n }, (_, i) => ({
    prompt: pos.chars[i]?.text ?? "",
    uc: neg.chars[i]?.text ?? "",
    ...(pos.chars[i]?.center ? { center: pos.chars[i].center } : {}),
  }));
  const qt = s.tag_hint_qt ?? s.qualityToggle ?? raw.qualityToggle;
  const captionsRaw = s.director_reference_descriptions ?? rec(s.extra_passthrough_testing).director_reference_descriptions;
  return {
    prompt: pos.base || str(s.prompt ?? raw.prompt) || textChunks.Description || "",
    uc: neg.base || str(s.uc ?? raw.uc ?? s.negative_prompt),
    characters,
    seed: num(s.seed),
    steps: num(s.steps),
    scale: num(s.scale ?? s.cfg_scale),
    cfgRescale: num(s.cfg_rescale),
    sampler: str(s.sampler) || undefined,
    noiseSchedule: str(s.noise_schedule) || undefined,
    width: num(s.width),
    height: num(s.height),
    sourceModel: textChunks.Source || str(raw.Source ?? raw.source ?? raw.model ?? s.model) || undefined,
    referenceCaptions: Array.isArray(captionsRaw) ? captionsRaw.map((value) => parseBaseCaption(
      typeof value === "string" ? value : captions(value).base,
    )) : undefined,
    qualityToggle: qt === undefined ? undefined : qt === true || qt === 1 || qt === "1" || qt === "true",
    raw,
  };
}

/**
 * 바이트에서 메타데이터를 읽는다. stealth 알파가 필요하면 `readAlpha`를 부른다
 * (브라우저에서는 src/lib/imageMetadata.ts가 캔버스로 알파 채널을 넘긴다).
 */
export async function readNaiMeta(bytes: Uint8Array, readAlpha: () => Promise<Uint8Array>): Promise<NaiMeta> {
  if (isPng(bytes)) {
    const chunks = parsePngTextChunks(bytes);
    const texts: Record<string, string> = {};
    for (const c of chunks) if (c.text !== undefined) texts[c.keyword] = c.text;
    const comment = chunks.find((c) => c.keyword === "Comment");
    let commentText = comment?.text;
    if (comment && commentText === undefined && comment.compressed) commentText = await decompress(comment.compressed, "deflate");
    if (commentText) return toNaiMeta(parseMetadataJson(commentText), texts);
    const stealth = decodeStealthPayload(await readAlpha());
    if (stealth) return toNaiMeta(parseMetadataJson(await decompress(stealth, "gzip")), texts);
  } else if (isWebp(bytes)) {
    const comment = parseWebpExifUserComment(bytes);
    if (comment) return toNaiMeta(parseMetadataJson(comment));
    const stealth = decodeStealthPayload(await readAlpha());
    if (stealth) return toNaiMeta(parseMetadataJson(await decompress(stealth, "gzip")));
  } else {
    throw new ImageMetadataError("NovelAI에서 받은 PNG나 WebP를 골라 주세요.");
  }
  throw new ImageMetadataError("이 이미지에서 NovelAI 메타데이터를 찾지 못했습니다.");
}
