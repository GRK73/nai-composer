import { describe, expect, it } from "vitest";
import { migrateCharacter, migrateStyle } from "./repo";

describe("저장 JSON 마이그레이션 (빠진 필드 채우기)", () => {
  it("옛 캐릭터 JSON에 새 필드를 채운다", () => {
    const t = migrateCharacter({ schemaVersion: 1, id: "c1", name: "유나", appearance: [{ entryId: "appearance.long_hair" }], body: { tags: [] } });
    expect(t.model).toBe("female");
    expect(t.body.height).toEqual({ step: "normal", fine: 0 });
    expect(t.baseOutfit).toEqual({ name: "기본", parts: {}, wearState: [] });
    expect(t.outfitSets).toEqual([]);
    expect(t.appearance).toHaveLength(1);
  });
  it("잘못된 키 단계는 보통으로", () => {
    expect(migrateCharacter({ body: { height: { step: "giant" } } }).body.height.step).toBe("normal");
  });
  it("그림체 프리셋 설정은 기본값 위에 덮는다", () => {
    const p = migrateStyle({ id: "s", name: "x", settings: { steps: 28 } });
    expect(p.settings.steps).toBe(28);
    expect(p.settings.sampler).toBe("k_euler_ancestral");
    expect(p.sampleImages).toEqual([]);
  });
});
