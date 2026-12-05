import { describe, expect, it } from "vitest";
import { assemble } from "../core/assemble";
import { breastTag } from "../core/body";
import { db, recipe, slot } from "../core/testFixtures";
import { blankTemplate, useCharacter } from "./character";

describe("가슴 단계 기본값", () => {
  it("새 여성 템플릿과 성별 변경에 가슴 크기를 자동 설정하지 않는다", () => {
    const fresh = blankTemplate("female");
    expect(breastTag(fresh)).toBeUndefined();
    expect(assemble(recipe([slot.char(1, fresh)]), db.lookup).request.characters[0].prompt).toBe("girl");
    useCharacter.getState().newDraft("male");
    useCharacter.getState().setModel("female");
    expect(breastTag(useCharacter.getState().draft)).toBeUndefined();
  });

  it("명시적으로 고른 보통 값과 프리셋 값은 그대로 출력한다", () => {
    const chosen = blankTemplate("female");
    chosen.body.sliders.breasts = 2;
    expect(breastTag(chosen)?.tag).toBe("medium breasts");
    useCharacter.getState().newDraft("female");
    useCharacter.getState().applyPreset("glamour");
    expect(breastTag(useCharacter.getState().draft)?.tag).toBe("large breasts");
  });
});
