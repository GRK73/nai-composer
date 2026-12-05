import { describe, expect, it } from "vitest";
import { assemble } from "./assemble";
import { estimateCost } from "./api/cost";
import { buildGenerateBody } from "./api/request";
import { isPlaceholder, type VariationPlan } from "./model";
import { builtInTemplates, defaultRecipe, fillSceneTemplate, makeSceneTemplate, pendingPlaceholders, prepareSceneTemplate, snapshot } from "./scenes";
import { character, db, recipe, slot, style, t } from "./testFixtures";
import { expandVariations, parseSeeds, variationSummary } from "./variation";

describe("변형 생성", () => {
  const tags = [[t("smile")], [t("angry")], [t("surprised")]];
  const r = recipe([slot.char(1, character("A")), slot.expr({ 1: [t("smile")] }), slot.scene([t("classroom")])]);
  const plan: VariationPlan = {
    axes: [{ slotId: "s_expr", character: 1, options: tags }],
    seeds: [10, 20],
  };

  it("표정 3종과 시드 2개를 곱하고 원본 슬롯을 유지한다", () => {
    const jobs = expandVariations(r, plan, 20, db.lookup);
    expect(jobs.map((job) => job.seed)).toEqual([10, 20, 10, 20, 10, 20]);
    expect(jobs.map((job) => assemble(job.recipe, db.lookup).request.characters[0].prompt)).toEqual([
      "girl, smile", "girl, smile", "girl, angry", "girl, angry", "girl, surprised", "girl, surprised",
    ]);
    expect(assemble(r, db.lookup).request.characters[0].prompt).toBe("girl, smile");
  });

  it("잠긴 축과 꺼진 캐릭터의 축을 빼고 상한을 검사한다", () => {
    const locked = { ...r, slots: r.slots.map((s) => s.type === "expression" ? { ...s, locked: true } : s) };
    const disabled = { ...r, slots: r.slots.map((s) => s.type === "character" ? { ...s, enabled: false } : s) };
    expect(variationSummary(locked, plan, 20)).toMatchObject({ count: 2, skipped: 1 });
    expect(variationSummary(disabled, plan, 20)).toMatchObject({ count: 2, skipped: 1 });
    expect(() => expandVariations(r, plan, 5, db.lookup)).toThrow("상한");
  });

  it("의상 옵션을 캐릭터별로 적용하고 중복·범위 밖 시드를 거절한다", () => {
    const withOutfit = { ...r, slots: [...r.slots, { id: "outfit", type: "outfit" as const, enabled: true, locked: false, perCharacter: {} }] };
    const jobs = expandVariations(withOutfit, { axes: [
      { slotId: "outfit", character: 1, options: [[t("scarf")], [t("shoes")]] },
    ], seeds: [100] }, 20, db.lookup);
    expect(assemble(jobs[0].recipe, db.lookup).request.characters[0].prompt).toContain("scarf");
    expect(assemble(jobs[1].recipe, db.lookup).request.characters[0].prompt).toContain("shoes");
    expect(parseSeeds("123, 456\n4294967295")).toEqual([123, 456, 4294967295]);
    expect(() => parseSeeds("3, 3")).toThrow();
    expect(() => parseSeeds("4294967296")).toThrow();
  });
});

describe("장면 템플릿", () => {
  it("모든 빈 자리를 채워야 새 복사본을 만들 수 있다", () => {
    const base = defaultRecipe("base");
    const draft = makeSceneTemplate(base, "test_template");
    const template = prepareSceneTemplate(draft, base, draft.placeholders);
    const person = character("A", { appearance: [t("red hair")] });
    const fills = {
      character: { slot_c1: snapshot({ data: person, updatedAt: "2026-12-05" }) },
      style: { slot_style: snapshot({ data: style(), updatedAt: "2026-12-05" }) },
    };
    expect(pendingPlaceholders(template.recipe)).toBe(true);
    expect(() => fillSceneTemplate(template, { ...fills, style: {} }, "r")).toThrow("빈 자리");
    const filled = fillSceneTemplate(template, fills, "new_recipe");
    expect(pendingPlaceholders(filled)).toBe(false);
    expect(filled.id).toBe("new_recipe");
    fills.character.slot_c1.data.appearance.length = 0;
    expect(assemble(filled, db.lookup).request.characters[0].prompt).toContain("red hair");
    const c = filled.slots.find((s) => s.type === "character");
    expect(c?.locked).toBe(true);
    expect(c?.type === "character" && isPlaceholder(c.source)).toBe(false);
  });

  it("기본 템플릿은 실제 태그를 쓰고 투명 배경 요청 힌트를 보낸다", () => {
    const template = builtInTemplates.find((item) => item.id === "builtin_transparent")!;
    const filled = fillSceneTemplate(template, {
      character: { slot_c1: snapshot({ data: character("A"), updatedAt: "" }) },
      style: { slot_style: snapshot({ data: style(), updatedAt: "" }) },
    }, "transparent");
    const result = assemble(filled, db.lookup);
    expect(result.warnings).toEqual([]);
    expect(result.request.base).toContain("transparent background");
    expect(buildGenerateBody(result.request, 42).parameters).toMatchObject({ straight_alpha: true, tag_hint_transparent_background: true });
    expect(estimateCost(result.request, false)).toEqual({ estimated: 26, paid: 26 });
    expect(estimateCost(result.request, true).estimated).toBe(0);
  });
});

describe("토큰 예산", () => {
  it("보충 문장을 제외하고 고유 외형·고정 항목을 남긴다", () => {
    const large = "extra ".repeat(2_000).trim();
    const result = assemble(recipe([
      slot.char(1, character("A", { appearance: [t("red hair", { pinned: true })], appearanceSentences: [large] })),
    ]), db.lookup);
    expect(result.tokens.estimated).toBeLessThan(result.tokens.limit);
    expect(result.request.characters[0].prompt).toContain("red hair");
    expect(result.log.some((entry) => entry.stage === "budget")).toBe(true);
    expect(result.blocks.flatMap((block) => block.lines).find((line) => line.text === large)?.excluded).toBe("토큰 예산");
  });
});
