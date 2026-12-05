// 구도·자세 슬롯의 넣을 곳·역할 (source#/target#/mutual#) — 명세 5.4.4, 5.8 캐릭터 순서의 "역할"
import { describe, expect, it } from "vitest";
import { assemble } from ".";
import { character, db, recipe, slot, t } from "../testFixtures";

const a = character("A", { appearance: [t("red hair")] });
const b = character("B", { model: "male", appearance: [t("black hair")] });
const two = (tags: Parameters<typeof slot.comp>[0]) => assemble(recipe([slot.char(1, a), slot.char(2, b), slot.comp(tags)]), db.lookup);

describe("2인 행위 역할", () => {
  it("1 → 2: Base에 행위, 캐릭터 1 source#, 캐릭터 2 target#", () => {
    const res = two([t("fellatio", { assign: "c2>c1" })]);
    expect(res.request.base).toBe("1boy, 1girl, fellatio");
    expect(res.request.characters[0].prompt).toBe("girl, red hair, target#fellatio");
    expect(res.request.characters[1].prompt).toBe("boy, black hair, source#fellatio");
  });

  it("서로: 양쪽 mutual#, 가중치도 따라감", () => {
    const res = two([t("french kiss", { assign: "mutual", weight: 1.2 })]);
    expect(res.request.base).toBe("1boy, 1girl, 1.2::french kiss::");
    expect(res.request.characters[0].prompt).toBe("girl, red hair, 1.2::mutual#french kiss::");
    expect(res.request.characters[1].prompt).toBe("boy, black hair, 1.2::mutual#french kiss::");
  });

  it("2인 체위(자세 분류)도 역할을 받고, 개인 자세는 고른 캐릭터에게", () => {
    const res = two([t("missionary", { assign: "c2>c1" }), t("spread legs"), t("kneeling", { assign: "c2" })]);
    expect(res.request.base).toBe("1boy, 1girl, missionary");
    expect(res.request.characters[0].prompt).toBe("girl, red hair, spread legs, target#missionary");
    expect(res.request.characters[1].prompt).toBe("boy, black hair, kneeling, source#missionary");
  });

  it("한 캐릭터만: 그 캐릭터 프롬프트에만 (자세 → 역할 → 표정 순서)", () => {
    const res = assemble(recipe([
      slot.char(1, a), slot.char(2, b),
      slot.comp([t("orgasm", { assign: "c1" }), t("ejaculation", { assign: "c2" })]),
      slot.expr({ 1: [t("ahegao")] }),
    ]), db.lookup);
    expect(res.request.base).toBe("1boy, 1girl");
    expect(res.request.characters[0].prompt).toBe("girl, red hair, orgasm, ahegao");
    expect(res.request.characters[1].prompt).toBe("boy, black hair, ejaculation");
  });

  it("역할 없는 행위는 기본 Base", () => {
    const res = two([t("sex"), t("sweat")]);
    expect(res.request.base).toBe("1boy, 1girl, sex, sweat");
    expect(res.request.characters[0].prompt).toBe("girl, red hair");
  });

  it("1인 장면이면 역할을 무시하고 Base에만", () => {
    const res = assemble(recipe([slot.char(1, a), slot.comp([t("masturbation"), t("dildo", { assign: "c1>c2" })])]), db.lookup);
    expect(res.request.base).toBe("1girl, masturbation, dildo");
    expect(res.request.characters[0].prompt).toBe("girl, red hair");
  });

  it("역할 태그는 자동 UC로 옮겨 가지 않는다", () => {
    const res = two([t("cunnilingus", { assign: "c1>c2" })]);
    expect(res.request.characters.map((c) => c.uc).join(", ")).not.toContain("cunnilingus");
  });

  it("성인 선택지는 r18, 2인 행위만 역할 가능", () => {
    const entry = (tag: string) => db.entries.find((e) => e.tag === tag)!;
    expect(entry("fellatio")).toMatchObject({ rating: "r18", group: "성인", interaction: true });
    expect(entry("missionary")).toMatchObject({ category: "pose", interaction: true });
    expect(entry("masturbation").interaction).toBeUndefined();
    expect(entry("hug")).toMatchObject({ rating: "all", interaction: true });
  });
});
