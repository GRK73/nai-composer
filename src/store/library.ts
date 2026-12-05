// 저장된 캐릭터 템플릿·그림체 프리셋 목록 (캐릭터 빌더·그림체 화면·스튜디오가 함께 씀)

import { create } from "zustand";
import type { CharacterTemplate, StylePreset } from "../core/model";
import { repo, type Stored } from "../lib/repo";

interface LibraryState {
  characters: Stored<CharacterTemplate>[];
  styles: Stored<StylePreset>[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  saveCharacter: (t: CharacterTemplate) => Promise<Stored<CharacterTemplate>>;
  deleteCharacter: (id: string) => Promise<void>;
  saveStyle: (p: StylePreset) => Promise<Stored<StylePreset>>;
  deleteStyle: (id: string) => Promise<void>;
}

export const useLibrary = create<LibraryState>()((set, get) => ({
  characters: [],
  styles: [],
  loaded: false,
  error: null,
  load: async () => {
    try {
      const [characters, styles] = await Promise.all([repo.listCharacters(), repo.listStyles()]);
      set({ characters, styles, loaded: true, error: null });
    } catch (e) {
      set({ error: `저장소 읽기 실패: ${e}`, loaded: true });
    }
  },
  saveCharacter: async (t) => {
    const row = await repo.saveCharacter(t);
    set({ characters: [row, ...get().characters.filter((c) => c.id !== t.id)] });
    return row;
  },
  deleteCharacter: async (id) => {
    await repo.deleteCharacter(id);
    set({ characters: get().characters.filter((c) => c.id !== id) });
  },
  saveStyle: async (p) => {
    const row = await repo.saveStyle(p);
    set({ styles: [row, ...get().styles.filter((s) => s.id !== p.id)] });
    return row;
  },
  deleteStyle: async (id) => {
    await repo.deleteStyle(id);
    set({ styles: get().styles.filter((s) => s.id !== id) });
  },
}));
