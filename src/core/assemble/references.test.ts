import { describe, expect, it } from "vitest";
import { estimateCost } from "../api/cost";
import { buildGenerateBody } from "../api/request";
import { parseBaseCaption, planReferenceCrop, REFERENCE_BUCKETS, toBaseCaption } from "../api/references";
import { toNaiMeta } from "../metadata";
import type { CharacterReference, Slot } from "../model";
import { builtInTemplates, createReferenceSheet } from "../scenes";
import { referenceSyncHash } from "../sheets";
import { character, db, recipe, slot, style, t } from "../testFixtures";
import { assemble } from "./index";

const ref = (name: string, patch: Partial<CharacterReference> = {}): CharacterReference => ({
  imagePath: name, kind: "character&style", strength: 1, ...patch,
});

describe("V5 레퍼런스 요청", () => {
  it("97개 버킷에서 종횡비가 가장 가까운 크기로 중앙 크롭한다", () => {
    expect(REFERENCE_BUCKETS).toHaveLength(97);
    expect(new Set(REFERENCE_BUCKETS.map((size) => size.join("×"))).size).toBe(97);
    expect(planReferenceCrop(832, 1216)).toEqual({
      width: 832, height: 1216, resizedWidth: 832, resizedHeight: 1216, left: 0, top: 0,
    });
    expect(planReferenceCrop(1600, 100)).toMatchObject({ width: 4096, height: 256 });
    const crop = planReferenceCrop(1500, 500);
    expect(crop.left).toBe(Math.floor((crop.resizedWidth - crop.width) / 2));
    expect(crop.top).toBe(Math.floor((crop.resizedHeight - crop.height) / 2));
    expect(crop.width * crop.height).toBeLessThanOrEqual(1_048_576);
  });

  it("API 종류와 옷 선호를 양방향 변환하고 메타데이터에서 읽는다", () => {
    for (const caption of ["character", "character_mainoutfit", "character&style", "character&style_anyoutfit", "style", "costume"]) {
      const { kind, preferSameOutfit } = parseBaseCaption(caption);
      expect(toBaseCaption(kind, preferSameOutfit)).toBe(caption);
    }
    expect(parseBaseCaption("unknown")).toEqual({ kind: "character" });
    expect(toNaiMeta({ director_reference_descriptions: [
      { caption: { base_caption: "character_mainoutfit" } }, "costume",
    ] }).referenceCaptions).toEqual([{ kind: "character", preferSameOutfit: true }, { kind: "costume" }]);
  });

  it("장면 의상을 덮어쓰면 옛 의상 이미지를 장면용 이미지로 바꾼다", () => {
    const model = character("A", { references: [ref("sheet", { isSheet: true }), ref("clothes", { kind: "costume", strength: 2.5 })] });
    const override: Slot = { id: "o", type: "outfit", enabled: true, locked: false, perCharacter: { 1: { start: "empty", references: [{ imagePath: "new-clothes", strength: 2.5 }] } } };
    const input = recipe([slot.char(1, model), slot.style(style({ styleRefs: [{ imagePath: "style", strength: 0.8 }] })), override]);
    const result = assemble(input, db.lookup);
    expect(result.request.references.map((r) => r.imagePath)).toEqual(["sheet", "new-clothes", "style"]);
    expect(result.request.references[1].origin).toMatchObject({ slotId: "o", slotType: "outfit", character: 1 });
    expect(model.references[0].preferSameOutfit).toBeUndefined();
    expect(result.request.uc).toContain("multiple views, reference sheet");
    const parameters = buildGenerateBody(result.request, 42).parameters;
    expect(parameters.director_reference_descriptions).toEqual(["character&style_anyoutfit", "costume", "style"].map((type) => ({
      caption: { base_caption: type, char_captions: [] }, legacy_uc: false,
    })));
    expect(parameters.director_reference_strength_values).toEqual([1, 2.5, 0.8]);
    expect(parameters.director_reference_secondary_strength_values).toEqual([0, 0, 0]);
    expect(parameters.director_reference_information_extracted).toEqual([1, 1, 1]);
    expect(parameters).not.toHaveProperty("director_reference_images");
    expect(estimateCost(result.request, true).estimated).toBe(15);
  });

  it("장면 의상이 있으면 템플릿 costume을 빼고, 의상 슬롯을 끄면 원본을 되살린다", () => {
    const model = character("A", { references: [ref("character"), ref("old-costume", { kind: "costume" })] });
    const outfit: Extract<Slot, { type: "outfit" }> = { id: "o", type: "outfit", enabled: true, locked: false,
      perCharacter: { 1: { start: "template", wearState: [t("open clothes")] } } };
    const c = slot.char(1, model);
    const input = recipe([c, outfit]);
    expect(assemble(input, db.lookup).request.references.map((r) => r.imagePath)).toEqual(["character"]);
    outfit.enabled = false;
    expect(assemble(input, db.lookup).request.references.map((r) => r.imagePath)).toEqual(["character", "old-costume"]);
    outfit.enabled = true;
    outfit.perCharacter[1] = { start: "template", references: [{ imagePath: "scene-costume", strength: 0.7 }] };
    if (c.type === "character") c.useReferences = false;
    expect(assemble(input, db.lookup).request.references).toEqual([
      expect.objectContaining({ imagePath: "scene-costume", kind: "costume" }),
    ]);
  });

  it("서로 다른 인물의 이미지 혼합 가능성, 슬롯 해제, 상한을 반영한다", () => {
    const a = slot.char(1, character("A", { references: [ref("a")] }));
    const b = slot.char(2, character("B", { references: [ref("b")] }));
    expect(assemble(recipe([a, b]), db.lookup).warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "reference", message: expect.stringContaining("섞일 수 있습니다") }),
    ]));
    if (b.type === "character") b.useReferences = false;
    expect(assemble(recipe([a, b]), db.lookup).request.references.map((r) => r.imagePath)).toEqual(["a"]);
    const big = assemble(recipe([slot.char(1, character("A", {
      references: Array.from({ length: 17 }, (_, i) => ref(String(i))),
    }))]), db.lookup);
    expect(() => buildGenerateBody(big.request, 42)).toThrow("최대 16장");
  });
});

describe("시트 조립과 동기화", () => {
  it("정면·측면·후면 좌표를 보내고 뒷면에서 얼굴 세부를 제외한다", () => {
    const front = db.entries.find((entry) => entry.facing === "front" && entry.identity === "mid")!;
    const model = character("A", {
      appearance: [t("red hair"), { entryId: front.id }],
      appearanceSentences: ["Her hair reaches her shoulders."],
      references: [ref("old")],
    });
    const result = assemble(createReferenceSheet(model), db.lookup);
    const characters = result.request.characters;
    expect(result.request.settings).toMatchObject({ width: 1216, height: 832 });
    expect(characters.map((c) => c.center?.x)).toEqual([0.18, 0.5, 0.82]);
    expect(characters[0].prompt).toContain(front.tag);
    expect(characters[2].prompt).not.toContain(front.tag);
    expect(characters[2].prompt).toContain("red hair, from behind\nHer hair");
    expect(result.request.references).toEqual([]);
    expect(builtInTemplates.find((item) => item.id === "builtin_expression_sheet")?.recipe.sheetLayout?.boxes).toHaveLength(6);
  });

  it("외형·체형·기본 의상을 바꿀 때만 다시 맞춰야 한다", () => {
    const base = character("A");
    const hash = referenceSyncHash(base);
    expect(referenceSyncHash({ ...base, notes: { speech: "memo" }, references: [ref("a")] })).toBe(hash);
    expect(referenceSyncHash({ ...base, appearance: [t("red hair")] })).not.toBe(hash);
    expect(referenceSyncHash({ ...base, body: { ...base.body, sliders: { breasts: 4 } } })).not.toBe(hash);
    expect(referenceSyncHash({ ...base, baseOutfit: { ...base.baseOutfit, parts: { shoes: [t("shoes")] } } })).not.toBe(hash);
  });
});

describe("crossUC", () => {
  const a = character("A", { appearance: [t("red hair"), t("blue eyes")], baseOutfit: {
    name: "기본", wearState: [], parts: { collar: [t("scarf", { color: "red" })] },
  } });
  const b = character("B", { appearance: [t("blonde hair"), t("blue eyes")], baseOutfit: {
    name: "기본", wearState: [], parts: { collar: [t("scarf", { color: "blue" })], shoes: [t("shoes")] },
  } });

  it("공통 태그를 빼고 상대 머리색·의상 색만 UC에 넣는다", () => {
    const result = assemble(recipe([slot.char(1, a), slot.char(2, b)]), db.lookup);
    expect(result.request.characters[0].uc).toContain("1.3::blonde hair::");
    expect(result.request.characters[0].uc).toContain("blue scarf");
    expect(result.request.characters[0].uc).not.toContain("blue eyes");
    expect(result.request.characters[0].uc).not.toContain("red scarf");
  });

  it("샷 밖 의상·직접 제외한 자동 UC를 빼고 상한을 적용한다", () => {
    const result = assemble(recipe([slot.char(1, a), slot.char(2, b), slot.comp([t("close-up")])], {
      crossUc: { excluded: { 1: ["blonde hair"] } },
    }), db.lookup, { crossUcLimit: 1 });
    expect(result.request.characters[0].uc).not.toContain("shoes");
    expect(result.request.characters[0].uc).not.toContain("blonde hair");
    expect(result.blocks.find((block) => block.key === "charUc1")?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ crossUcKey: "blonde hair", crossUcFor: 1, excluded: "직접 제외" }),
    ]));
  });
});
