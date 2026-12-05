import { describe, expect, it } from "vitest";
import { autoFix } from ".";
import { db } from "../testFixtures";

describe("태그 DB 데이터", () => {
  it("선택지가 있고 id가 겹치지 않음", () => {
    expect(db.entries.length).toBeGreaterThan(400);
    expect(new Set(db.entries.map((e) => e.id)).size).toBe(db.entries.length);
  });
  it("초성 자동 생성", () => {
    expect(db.entries.find((e) => e.tag === "serafuku")?.chosung).toBe("ㅅㅇㄹㅂ");
  });
  it("성인 항목은 분류 안 하위 그룹 + rating r18", () => {
    const nude = db.entries.find((e) => e.tag === "nude")!;
    expect(nude.category).toBe("outfit");
    expect(nude.subcategory).toBe("착용 상태");
    expect(nude.rating).toBe("r18");
  });
});

describe("검색 (명세 4.4)", () => {
  it("한글 이름", () => expect(db.search("세일러")[0].tag).toBe("serafuku"));
  it("초성", () => expect(db.search("ㅅㅇㄹㅂ").map((e) => e.tag)).toContain("serafuku"));
  it("영어 태그", () => expect(db.search("pleated skirt")[0].tag).toBe("pleated skirt"));
  it("별칭", () => expect(db.search("세라복").map((e) => e.tag)).toContain("serafuku"));
  it("분류 거르기", () => {
    expect(db.search("머리", { category: "outfit" }).every((e) => e.category === "outfit")).toBe(true);
  });
  it("약한 태그는 기본 숨김", () => {
    expect(db.search("frustrated").map((e) => e.tag)).not.toContain("frustrated");
    expect(db.search("frustrated", { includeWeak: true }).map((e) => e.tag)).toContain("frustrated");
  });
});

describe("검사기 (명세 4.3)", () => {
  it("정상 태그", () => expect(db.check("white hair").status).toBe("ok"));
  it("밑줄 표기도 받음", () => expect(db.check("white_hair").status).toBe("ok"));
  it("NAI 개명", () => {
    const c = db.check("v");
    expect(c).toEqual({ status: "renamed", tag: "v", replacement: "peace sign" });
    expect(autoFix(c)).toBe("peace sign");
  });
  it("Danbooru 폐지 → 대체", () => {
    const c = db.check("hairpin");
    expect(c.status).toBe("retired");
    expect(autoFix(c)).toBe("hairclip");
  });
  it("V5 기준일 뒤에 생긴 새 이름은 V5 이름으로 (qipao → china dress)", () => {
    const c = db.check("qipao");
    expect(c).toMatchObject({ status: "alias", canonical: "china dress", afterBaseline: true });
    expect(autoFix(c)).toBe("china dress");
    expect(db.check("china dress").status).toBe("ok");
  });
  it("V5 기준일 뒤에 생긴 태그는 경고", () => {
    expect(db.check("mechanical magical girl").status).toBe("newer");
  });
  it("새 이름으로 검색해도 V5 이름 선택지가 나옴", () => {
    expect(db.search("qipao")[0].tag).toBe("china dress");
  });
  it("대체가 하나로 안 정해지는 폐지 태그는 자동 교체 안 함", () => {
    expect(autoFix(db.check("three quarter view"))).toBeUndefined();
  });
  it("모르는 태그", () => expect(db.check("crimson pleated skirt").status).toBe("unknown"));
});
