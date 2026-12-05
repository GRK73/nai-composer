import { describe, expect, it } from "vitest";
import { assemble } from ".";
import { buildGenerateBody } from "../api/request";
import { V5_QUALITY_TAGS } from "../api/presets";
import { DEFAULT_SETTINGS } from "../model";
import { character, db, recipe, slot, style, t } from "../testFixtures";
import { countTags } from "./emit";
import { stepWeight, weighted } from "./weight";

const lookup = db.lookup;

describe("weighted — V5 가중치 파서 함정", () => {
  it("평범한 태그", () => expect(weighted("large breasts", 1.2)).toBe("1.2::large breasts::"));
  it("가중치 1이나 없음은 그대로", () => {
    expect(weighted("smile")).toBe("smile");
    expect(weighted("smile", 1)).toBe("smile");
  });
  it("숫자로 끝나면 쉼표+공백", () => expect(weighted("artist:as109", 0.45)).toBe("0.45::artist:as109, ::"));
  it("괄호로 끝나면 공백", () => expect(weighted("henriiku (ahemaru)", 0.8)).toBe("0.8::henriiku (ahemaru) ::"));
  it("연도 태그는 가중치 무시", () => expect(weighted("year 2024", 1.15)).toBe("year 2024"));
  it("음수 가중치", () => expect(weighted("simple background", -1)).toBe("-1::simple background::"));
});

describe("stepWeight — 단계 슬라이더 (명세 5.1.3)", () => {
  const breasts = ["flat chest", "small breasts", "medium breasts", "large breasts", "huge breasts", "gigantic breasts"];
  it("3.5 → 1.2::large breasts::", () => expect(stepWeight(3.5, breasts)).toEqual({ tag: "large breasts", weight: 1.2 }));
  it("정수는 가중치 없음", () => expect(stepWeight(2, breasts)).toEqual({ tag: "medium breasts" }));
  it("3.8 → huge 약하게", () => expect(stepWeight(3.8, breasts)).toEqual({ tag: "huge breasts", weight: 0.92 }));
});

describe("countTags", () => {
  it("인원수", () => {
    expect(countTags(["girl"])).toEqual(["1girl"]);
    expect(countTags(["girl", "girl"])).toEqual(["2girls"]);
    expect(countTags(["girl", "boy"])).toEqual(["1boy", "1girl"]);
  });
});

describe("assemble — 1인", () => {
  const yuna = character("유나", {
    appearance: [t("short hair"), t("black hair"), t("blue eyes")],
    body: { preset: "", sliders: {}, tags: [], height: { step: "short", fine: 0 } },
    baseOutfit: { name: "교복", parts: { top: [t("serafuku")], bottom: [t("pleated skirt", { color: "navy blue" })] }, wearState: [] },
    characterUC: ["glasses"],
  });
  const r = recipe([
    slot.style(style({ rawStyle: "1.1::artist:ningen_mame::, 0.7::artist:karameru::", uc: "lowres" })),
    slot.char(1, yuna),
    slot.scene([t("classroom"), t("sunset")], ["Warm light falls across the empty desks."]),
    slot.comp([t("cowboy shot"), t("standing")]),
    slot.expr({ 1: [t("smile")] }),
  ]);
  const res = assemble(r, lookup);

  it("Base 순서: 인원수 → 구도 → 장면 → 그림체, 문장은 다음 줄", () => {
    expect(res.request.base).toBe(
      "1girl, cowboy shot, classroom, sunset, 1.1::artist:ningen_mame::, 0.7::artist:karameru::\nWarm light falls across the empty desks.",
    );
  });
  it("캐릭터 순서: girl → 외형 → 체형(키) → 의상(색) → 자세 → 표정", () => {
    expect(res.request.characters[0].prompt).toBe(
      "girl, short hair, black hair, blue eyes, petite, serafuku, navy blue pleated skirt, standing, smile",
    );
  });
  it("UC와 캐릭터 UC", () => {
    expect(res.request.uc).toBe("lowres");
    expect(res.request.characters[0].uc).toBe("glasses");
  });
  it("3D 없으면 AI 자동 배치", () => expect(res.request.useCoords).toBe(false));
  it("결과 패널 블록마다 출처 슬롯", () => {
    const base = res.blocks.find((b) => b.key === "base")!;
    expect(base.lines.find((l) => l.text === "classroom")?.origin.slotId).toBe("s_scene");
    expect(base.lines.find((l) => l.text === "1girl")?.origin.slotType).toBe("auto");
  });
});

describe("assemble — 체형 슬라이더·HEX 색 문장 (M2)", () => {
  it("가슴 3.5 → 체형 자리에 1.2::large breasts::, 색 문장은 문장 레이어", () => {
    const c = character("A", {
      appearance: [t("long hair"), t("red hair")],
      colors: { hair: { hex: "#760C0C" }, sentences: ["Her hair is a deep, dark wine red."] },
      body: { preset: "voluptuous", sliders: { breasts: 3.5 }, tags: [t("curvy")], height: { step: "normal", fine: 0 } },
    });
    const res = assemble(recipe([slot.char(1, c)]), lookup);
    expect(res.request.characters[0].prompt).toBe("girl, long hair, red hair, 1.2::large breasts::, curvy\nHer hair is a deep, dark wine red.");
  });
  it("외형은 고른 순서가 아니라 카탈로그 순서 (길이 → 스타일 → 색 → 눈)", () => {
    const c = character("A", { appearance: [t("blue eyes"), t("red hair"), t("twintails"), t("long hair")] });
    expect(assemble(recipe([slot.char(1, c)]), lookup).request.characters[0].prompt).toBe("girl, long hair, twintails, red hair, blue eyes");
  });
  it("남성 모델은 가슴 슬라이더를 무시", () => {
    const c = character("B", { model: "male", body: { preset: "", sliders: { breasts: 3 }, tags: [], height: { step: "normal", fine: 0 } } });
    expect(assemble(recipe([slot.char(1, c)]), lookup).request.characters[0].prompt).toBe("boy");
  });
});

describe("assemble — 2인·충돌·중복", () => {
  it("2명 순서 = 슬롯 순서, 인원수 태그", () => {
    const r = recipe([slot.char(1, character("A")), slot.char(2, character("B", { model: "male" }))]);
    const res = assemble(r, lookup);
    expect(res.request.base.startsWith("1boy, 1girl")).toBe(true);
    expect(res.request.characters.map((c) => c.prompt)).toEqual(["girl", "boy"]);
  });
  it("세 번째 캐릭터는 무시하고 알림", () => {
    const r = recipe([slot.char(1, character("A")), slot.char(2, character("B")), { ...slot.char(2, character("C")), id: "s_c3" }]);
    const res = assemble(r, lookup);
    expect(res.request.characters).toHaveLength(2);
    expect(res.warnings.some((w) => w.message.includes("최대 2명"))).toBe(true);
  });
  it("하나만 고르는 분류에서 둘 → 경고만 (자동 해결 안 함)", () => {
    const r = recipe([slot.char(1, character("A", { appearance: [t("short hair"), t("long hair")] }))]);
    const res = assemble(r, lookup);
    expect(res.warnings.some((w) => w.kind === "exclusive")).toBe(true);
    expect(res.request.characters[0].prompt).toContain("short hair, long hair");
  });
  it("closed eyes ↔ looking at viewer 충돌 경고", () => {
    const r = recipe([slot.char(1, character("A")), slot.expr({ 1: [t("closed eyes"), t("looking at viewer")] })]);
    expect(assemble(r, lookup).warnings.some((w) => w.kind === "conflict")).toBe(true);
  });
  it("같은 블록 중복은 첫 번째만", () => {
    const r = recipe([slot.scene([t("classroom"), t("classroom")])]);
    const res = assemble(r, lookup);
    expect(res.request.base).toBe("classroom");
    expect(res.blocks[0].lines.filter((l) => l.excluded === "중복")).toHaveLength(1);
  });
  it("꺼진 슬롯은 건너뜀", () => {
    const r = recipe([{ ...slot.scene([t("classroom")]), enabled: false }]);
    expect(assemble(r, lookup).request.base).toBe("");
  });
});

describe("Quality Tags·UC 프리셋 (명세 5.6, 스킬 대조 #2)", () => {
  const withQuality = style({ settings: { ...DEFAULT_SETTINGS, qualityTags: true, ucPreset: "light" } });
  it("켜져 있으면 Base 끝에 V5 문자열 + 힌트", () => {
    const res = assemble(recipe([slot.style(withQuality), slot.scene([t("classroom")])]), lookup);
    expect(res.request.base).toBe(`classroom, ${V5_QUALITY_TAGS}`);
    expect(res.request.qualityHint).toBe(true);
    expect(res.request.uc.startsWith("lowres, bad hands")).toBe(true);
  });
  it("텍스트 슬롯이 켜지면 이 요청에서만 끄고 안내", () => {
    const res = assemble(
      recipe([
        slot.style(withQuality),
        slot.char(1, character("A", { appearance: [t("red hair")] })),
        { id: "s_text", type: "text", enabled: true, locked: false, bubbles: [{ speaker: 1, text: "Hello!", language: "english" }] },
      ]),
      lookup,
    );
    expect(res.request.qualityHint).toBe(false);
    expect(res.request.base).not.toContain("no text");
    expect(res.request.base).toContain("text, english text, speech bubble");
    expect(res.request.base).toContain('The red-haired girl says "Hello!" in a speech bubble.');
    expect(res.warnings.some((w) => w.message.includes("Quality Tags를 껐어요"))).toBe(true);
  });
});

describe("시트형 (명세 5.9.4)", () => {
  it("같은 캐릭터를 칸마다 반복, 인원수는 1명", () => {
    const r = recipe([slot.char(1, character("A", { appearance: [t("blonde hair")] }))], {
      sheetLayout: {
        character: 1,
        boxes: [
          { x: 0.18, y: 0.5, addTags: [] },
          { x: 0.5, y: 0.5, addTags: ["from side"] },
          { x: 0.82, y: 0.5, addTags: ["from behind"] },
        ],
      },
    });
    const res = assemble(r, lookup);
    expect(res.request.base).toBe("1girl");
    expect(res.request.useCoords).toBe(true);
    expect(res.request.characters.map((c) => c.prompt)).toEqual([
      "girl, blonde hair",
      "girl, blonde hair, from side",
      "girl, blonde hair, from behind",
    ]);
    expect(res.request.characters[2].center).toEqual({ x: 0.82, y: 0.5 });
  });
});

describe("buildGenerateBody (명세 5.10.1)", () => {
  const res = assemble(recipe([slot.char(1, character("A")), slot.scene([t("classroom")])]), lookup);
  const body = buildGenerateBody(res.request, 12345);
  const p = body.parameters as Record<string, any>;
  it("V5 Full 봉투", () => {
    expect(body.model).toBe("nai-diffusion-5-full");
    expect(body.action).toBe("generate");
    expect(body.input).toBe("1girl, classroom");
    expect(p.params_version).toBe(4);
  });
  it("기본 설정: 23 steps, 7.0, Euler A + karras, 1장", () => {
    expect([p.steps, p.scale, p.sampler, p.noise_schedule, p.n_samples]).toEqual([23, 7, "k_euler_ancestral", "karras", 1]);
    expect(p.prefer_brownian).toBe(true);
    expect(p.deliberate_euler_ancestral_bug).toBe(false);
  });
  it("캐릭터 캡션·UC·구형 필드", () => {
    expect(p.v4_prompt.caption.char_captions[0].char_caption).toBe("girl");
    expect(p.v4_negative_prompt.legacy_uc).toBe(false);
    expect(p.characterPrompts[0]).toMatchObject({ prompt: "girl", enabled: true });
  });
  it("PNG면 image_format을 보내지 않음 (미확인 필드)", () => expect("image_format" in p).toBe(false));
});
