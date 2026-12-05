import { describe, expect, it } from "vitest";
import { decodeStealthPayload, readNaiMeta } from ".";
import { parseStyleTxt, presetFromMeta } from "../styleImport";

const enc = new TextEncoder();

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  return out; // CRC는 읽기에서 검사하지 않으므로 0
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function text(keyword: string, value: string): Uint8Array {
  return chunk("tEXt", concat(enc.encode(keyword), new Uint8Array([0]), enc.encode(value)));
}

const SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const COMMENT = JSON.stringify({
  prompt: "2girls, classroom",
  uc: "lowres",
  steps: 28,
  scale: 5,
  cfg_rescale: 0.2,
  seed: 123456,
  sampler: "k_euler_ancestral",
  noise_schedule: "karras",
  width: 832,
  height: 1216,
  v4_prompt: { caption: { base_caption: "2girls, classroom, artist:foo", char_captions: [{ char_caption: "girl, red hair", centers: [{ x: 0.3, y: 0.5 }] }] } },
  v4_negative_prompt: { caption: { base_caption: "lowres, bad hands", char_captions: [{ char_caption: "blue hair" }] } },
});

describe("PNG 텍스트 청크", () => {
  it("Comment JSON + Source(모델명)", async () => {
    const png = concat(SIG, text("Source", "NovelAI Diffusion V4.5 4BDE2A90"), text("Comment", COMMENT), chunk("IEND", new Uint8Array()));
    const m = await readNaiMeta(png, async () => new Uint8Array());
    expect(m.prompt).toBe("2girls, classroom, artist:foo");
    expect(m.uc).toBe("lowres, bad hands");
    expect(m.characters).toEqual([{ prompt: "girl, red hair", uc: "blue hair", center: { x: 0.3, y: 0.5 } }]);
    expect([m.seed, m.steps, m.scale, m.cfgRescale, m.width, m.height]).toEqual([123456, 28, 5, 0.2, 832, 1216]);
    expect(m.sourceModel).toBe("NovelAI Diffusion V4.5 4BDE2A90");
  });
});

describe("stealth 알파", () => {
  it("알파 최하위 비트에 숨긴 gzip JSON", async () => {
    const gz = new Uint8Array(await new Response(new Blob([enc.encode(COMMENT)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    const payload = concat(enc.encode("stealth_pngcomp"), new Uint8Array([0, 0, 0, 0]), gz);
    new DataView(payload.buffer).setUint32(15, gz.length * 8);
    const alpha = new Uint8Array(payload.length * 8 + 40).fill(254);
    payload.forEach((byte, i) => {
      for (let b = 0; b < 8; b++) alpha[i * 8 + b] = 254 | ((byte >> (7 - b)) & 1);
    });
    expect(decodeStealthPayload(new Uint8Array(500).fill(255))).toBeNull();
    const png = concat(SIG, chunk("IEND", new Uint8Array()));
    const m = await readNaiMeta(png, async () => alpha);
    expect(m.seed).toBe(123456);
  });
});

describe("WebP EXIF UserComment", () => {
  it("UNICODE 인코딩 JSON", async () => {
    // TIFF(II) 헤더 → IFD0(ExifIFD 포인터) → ExifIFD(UserComment)
    const body = new Uint8Array(COMMENT.length * 2);
    for (let i = 0; i < COMMENT.length; i++) new DataView(body.buffer).setUint16(i * 2, COMMENT.charCodeAt(i), true);
    const uc = concat(enc.encode("UNICODE\0"), body);
    const tiff = new Uint8Array(8 + 18 + 18 + uc.length);
    const v = new DataView(tiff.buffer);
    tiff.set(enc.encode("II"), 0);
    v.setUint16(2, 42, true);
    v.setUint32(4, 8, true);
    v.setUint16(8, 1, true); // IFD0 항목 1개
    v.setUint16(10, 0x8769, true);
    v.setUint16(12, 4, true);
    v.setUint32(14, 1, true);
    v.setUint32(18, 26, true); // ExifIFD 위치
    v.setUint16(26, 1, true);
    v.setUint16(28, 0x9286, true);
    v.setUint16(30, 7, true);
    v.setUint32(32, uc.length, true);
    v.setUint32(36, 44, true); // 데이터 위치
    tiff.set(uc, 44);
    const exif = concat(enc.encode("EXIF"), new Uint8Array(4), tiff, new Uint8Array(tiff.length % 2));
    new DataView(exif.buffer).setUint32(4, tiff.length, true);
    const riff = concat(enc.encode("RIFF"), new Uint8Array(4), enc.encode("WEBP"), exif);
    new DataView(riff.buffer).setUint32(4, riff.length - 8, true);
    const m = await readNaiMeta(riff, async () => new Uint8Array());
    expect(m.prompt).toBe("2girls, classroom, artist:foo");
  });
  it("NAI 이미지가 아니면 오류", async () => {
    await expect(readNaiMeta(enc.encode("hello"), async () => new Uint8Array())).rejects.toThrow();
  });
});

describe("그림체 txt (명세 5.2)", () => {
  const txt = `1.1::artist:ningen_mame::,
0.7::artist:karameru::,
aritst:typo kept,

UC
lowres, bad hands,
jpeg artifacts

Steps: 28
Guidance: 5
Guidance Rescale: 0.2
Sampler: Euler Ancestral
832x1216
Something odd`;
  it("태그·UC·설정 분리, 줄 끝 쉼표 제거, 오탈자 유지", () => {
    const p = parseStyleTxt(txt);
    expect(p.style).toBe("1.1::artist:ningen_mame::, 0.7::artist:karameru::, aritst:typo kept");
    expect(p.uc).toBe("lowres, bad hands, jpeg artifacts");
    expect(p.settings).toMatchObject({ steps: 28, scale: 5, cfgRescale: 0.2, sampler: "k_euler_ancestral", width: 832, height: 1216 });
    expect(p.unparsed).toEqual(["Something odd"]);
  });
  it("메타데이터 → 프리셋 초안 (원본 모델명 보존)", async () => {
    const png = concat(SIG, text("Source", "NovelAI Diffusion V4.5"), text("Comment", COMMENT), chunk("IEND", new Uint8Array()));
    const preset = presetFromMeta(await readNaiMeta(png, async () => new Uint8Array()), "p1", "가져온 그림체");
    expect(preset.sourceModel).toBe("NovelAI Diffusion V4.5");
    expect(preset.settings).toMatchObject({ steps: 28, scale: 5, width: 832 });
    expect(preset.uc).toBe("lowres, bad hands");
  });
});
