// 화면 전환 (다른 화면에서 "빌더에서 열기" 등으로 이동할 때 씀)

import { create } from "zustand";

export type Screen = "studio" | "character" | "vault" | "flow" | "settings";

export const useNav = create<{ screen: Screen; go: (s: Screen) => void }>()((set) => ({
  screen: "studio",
  go: (screen) => set({ screen }),
}));
