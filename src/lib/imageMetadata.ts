// 브라우저 쪽 메타데이터 읽기: 파일 → 바이트 + 알파 채널(캔버스) → core/metadata
// 알파 채널 읽기는 shiza2xx/nai-prompt-studio (MIT) src/image-metadata.ts `alphaFromFile`을 옮김 (열 우선 순서)

import { ImageMetadataError, readNaiMeta, type NaiMeta } from "../core/metadata";

async function alphaFromBlob(blob: Blob): Promise<Uint8Array> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new ImageMetadataError("이미지를 읽지 못했습니다.");
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8Array(canvas.width * canvas.height);
    let i = 0;
    for (let x = 0; x < canvas.width; x += 1) for (let y = 0; y < canvas.height; y += 1) alpha[i++] = rgba[(y * canvas.width + x) * 4 + 3];
    return alpha;
  } catch (e) {
    if (e instanceof ImageMetadataError) throw e;
    throw new ImageMetadataError("이미지를 읽지 못했습니다.");
  } finally {
    bitmap?.close();
  }
}

export async function readImageMeta(file: Blob): Promise<NaiMeta> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return readNaiMeta(bytes, () => alphaFromBlob(file));
}

/** 미리보기용 작은 썸네일 (data URL, 긴 변 256px) */
export async function thumbnailDataUrl(file: Blob, max = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * s);
  canvas.height = Math.round(bitmap.height * s);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.85);
}
