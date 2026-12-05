import { describe, expect, it } from "vitest";
import { eyeColor, hairColor, itemColorName, matchColor } from ".";

describe("matchColor — 가장 가까운 기본 색", () => {
  it.each([
    ["#000000", "hair", "black hair"],
    ["#ffffff", "hair", "white hair"],
    ["#b0b0b0", "hair", "grey hair"],
    ["#f5d76e", "hair", "blonde hair"],
    ["#3fd0d4", "hair", "aqua hair"],
    ["#6b4423", "hair", "brown hair"],
    ["#e75480", "hair", "pink hair"],
    ["#2e6fdc", "eyes", "blue eyes"],
    ["#f2c43a", "eyes", "yellow eyes"],
  ] as const)("%s (%s) → %s", (hex, part, tag) => {
    expect(matchColor(hex, part)?.tag).toBe(tag);
  });
  it("잘못된 HEX는 null", () => expect(matchColor("#xyz", "hair")).toBeNull());
  it("3자리 HEX", () => expect(matchColor("#000", "hair")?.tag).toBe("black hair"));
});

describe("hairColor — 명세 5.1.2 예시", () => {
  it("#760C0C → red hair + 깊고 어두운 와인 레드 문장", () => {
    const r = hairColor({ hex: "#760C0C" }, "Her")!;
    expect(r.tags).toEqual(["red hair"]);
    expect(r.sentences[0]).toMatch(/^Her hair is a .*deep, dark.* wine red\.$/);
  });
  it("기본 색과 비슷하면 문장 없음", () => {
    expect(hairColor({ hex: "#c0262c" }, "Her")!.sentences).toEqual([]);
  });
  it("그라데이션: 두 색 태그 + gradient hair + 문장", () => {
    const r = hairColor({ hex: "#151515", second: { hex: "#2e6fdc", mode: "gradient" } }, "Her")!;
    expect(r.tags).toEqual(["black hair", "blue hair", "gradient hair"]);
    expect(r.sentences[0]).toContain("fades from black at the roots to blue at the tips");
  });
  it("이너컬러", () => {
    const r = hairColor({ hex: "#f4f4f4", second: { hex: "#e75480", mode: "inner" } }, "His")!;
    expect(r.tags).toContain("colored inner hair");
    expect(r.sentences[0].startsWith("His hair is white on the outside")).toBe(true);
  });
});

describe("eyeColor·itemColorName", () => {
  it("눈", () => expect(eyeColor("#2e6fdc", "Her")!.tags).toEqual(["blue eyes"]));
  it("의상 팔레트 색", () => {
    expect(itemColorName("#1c3d8f")).toBe("blue");
    expect(itemColorName("#c0262c")).toBe("red");
  });
});
