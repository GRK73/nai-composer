import { invoke } from "@tauri-apps/api/core";
import { planReferenceCrop } from "../core/api/references";
import { backend, inApp } from "./backend";

const INPUT_LIMIT = 24 * 1024 * 1024;
let previewDb: Promise<IDBDatabase> | undefined;

function browserDb(): Promise<IDBDatabase> {
  return (previewDb ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nai-composer-assets", 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("references"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((e) => { previewDb = undefined; throw e; }));
}

async function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.readAsDataURL(blob);
  });
}

export async function prepareReferenceImage(file: Blob): Promise<Blob> {
  if (!file.size || file.size > INPUT_LIMIT) throw new Error("24MB 이하의 이미지 파일을 골라 주세요.");
  const bitmap = await createImageBitmap(file);
  try {
    const crop = planReferenceCrop(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이미지 편집 영역을 만들지 못했습니다.");
    ctx.imageSmoothingQuality = "high";
    // 잘라낸 버킷에 바로 그려 가로세로 비율이 극단적인 이미지도 큰 중간 캔버스를 만들지 않는다.
    ctx.drawImage(bitmap, -crop.left, -crop.top, crop.resizedWidth, crop.resizedHeight);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((png) => png ? resolve(png) : reject(new Error("레퍼런스 PNG를 만들지 못했습니다.")), "image/png");
    });
  } finally {
    bitmap.close();
  }
}

export async function importReference(file: Blob): Promise<string> {
  const png = await prepareReferenceImage(file);
  if (inApp) return invoke<string>("save_reference", { png: await toBase64(png) });

  const hash = await crypto.subtle.digest("SHA-256", await png.arrayBuffer());
  const asset = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const db = await browserDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("references", "readwrite");
    tx.objectStore("references").put(png, asset);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  return asset;
}

export async function referencePreview(asset: string): Promise<string> {
  if (inApp) return backend.imageUrl(await invoke<string>("reference_path", { asset }));
  const db = await browserDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction("references").objectStore("references").get(asset);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!blob) throw new Error("레퍼런스 이미지를 찾지 못했습니다.");
  return URL.createObjectURL(blob);
}

export async function importGeneratedReference(path: string): Promise<string> {
  const data = await invoke<string>("read_generated_image", { path });
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return importReference(new Blob([bytes]));
}
