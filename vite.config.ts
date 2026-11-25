import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Tauri 개발 서버 규칙: 고정 포트, 포트가 막혀 있으면 실패
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    watch: { ignored: ["**/src-tauri/**", "**/refs/**"] },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
