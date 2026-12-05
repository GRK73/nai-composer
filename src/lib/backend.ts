// Rust 명령·이벤트 래퍼 (명세 2.3). 토큰은 보내기만 하고 받지 않는다.

import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { RequestBody } from "../core/api/request";

export const inApp = isTauri();

export interface Account {
  tier: number;
  tierName: string;
  active: boolean;
  anlas: number | null;
  opusUsage: { percent: number; purchasedPercent?: number; isNegative?: boolean; timeUntilNextPercent?: number } | null;
}

export interface JobEvent {
  id: string;
  status: "queued" | "waiting" | "running" | "retrying" | "done" | "failed" | "cancelled";
  waitSecs?: number;
  attempt?: number;
  path?: string;
  format?: "png" | "webp";
  error?: string;
  label?: string;
}

export interface QueueSnapshot {
  paused: boolean;
  pauseReason: "user" | "token" | "payment" | null;
  running: string | null;
  pending: string[];
}

function need() {
  if (!inApp) throw new Error("브라우저 미리보기에서는 생성할 수 없습니다. 앱(npm run tauri dev)으로 실행해 주세요.");
}

export const backend = {
  async setToken(token: string) {
    need();
    await invoke("set_token", { token });
  },
  async clearToken() {
    need();
    await invoke("clear_token");
  },
  async hasToken(): Promise<boolean> {
    if (!inApp) return false;
    return invoke<boolean>("has_token");
  },
  async getAccount(): Promise<Account> {
    need();
    return invoke<Account>("get_account");
  },
  async enqueue(jobs: { id: string; body: RequestBody; label?: string; referenceAssets?: string[] }[]): Promise<string[]> {
    need();
    return invoke<string[]>("enqueue_jobs", { jobs });
  },
  async queue(action: "pause" | "resume" | "cancel" | "status", jobId?: string): Promise<QueueSnapshot> {
    need();
    return invoke<QueueSnapshot>("queue_control", { action, jobId });
  },
  onJob(cb: (e: JobEvent) => void): Promise<UnlistenFn> {
    if (!inApp) return Promise.resolve(() => {});
    return listen<JobEvent>("job_progress", (e) => cb(e.payload));
  },
  onQueue(cb: (s: QueueSnapshot) => void): Promise<UnlistenFn> {
    if (!inApp) return Promise.resolve(() => {});
    return listen<QueueSnapshot>("queue_state", (e) => cb(e.payload));
  },
  imageUrl(path: string): string {
    return inApp ? convertFileSrc(path) : "";
  },
};

/** 앱 창의 오류를 개발 콘솔로 보낸다 (브라우저 미리보기에서는 console만) */
export function devLog(level: "info" | "error", message: string) {
  if (level === "error") console.error(message);
  else console.info(message);
  if (inApp) void invoke("frontend_log", { level, message }).catch(() => {});
}

if (inApp && typeof window !== "undefined") {
  window.addEventListener("error", (e) => devLog("error", `${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => devLog("error", `unhandled: ${String(e.reason)}`));
}

export function newJobId(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;
  return `${stamp}_${Math.random().toString(36).slice(2, 8)}`;
}
