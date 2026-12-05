import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { assemble } from "../assemble";
import { buildGenerateBody } from "../api/request";
import type { SceneRecipe, Slot } from "../model";
import { character, db, recipe, slot, t } from "../testFixtures";
import { deriveGeometry } from "./derive";
import { projector, RAD, yawQuat } from "./math";
import { defaultActor, defaultScene, orbitCamera } from "./scene";
import { actorRig, applyPosePreset, JOINT_LABELS, POSE_PRESETS } from "./rig";

function with3D(slots: Slot[] = [slot.char(1, character("A")), slot.comp([])], patch: Partial<SceneRecipe> = {}) {
  return recipe(slots, { scene3d: defaultScene(slots.filter((item) => item.type === "character").length > 1), ...patch });
}

describe("3D 투영", () => {
  it("Three.js 카메라와 같은 프레임 좌표를 낸다", () => {
    const view = { ...orbitCamera(defaultScene().camera, 35, 26, 3.8), fov: 41, roll: 22 };
    const camera = new PerspectiveCamera(view.fov, 832 / 1216, 0.01, 200);
    camera.position.set(...view.position);
    camera.lookAt(new Vector3(...view.target));
    camera.rotateZ(view.roll * RAD);
    camera.updateMatrixWorld(true);
    const sample: [number, number, number] = [0.2, 1.4, 0.1];
    const expected = new Vector3(...sample).project(camera);
    const measured = projector(view, 832 / 1216)(sample);
    expect(measured.x).toBeCloseTo((1 + expected.x) / 2, 8);
    expect(measured.y).toBeCloseTo((1 - expected.y) / 2, 8);
  });

  it("GLB와 공용 뼈대에서 남녀 마네킹의 모든 조절 관절을 구한다", () => {
    for (const gender of ["female", "male"] as const) {
      const rig = actorRig(defaultActor(1), gender, 1);
      for (const joint of Object.keys(JOINT_LABELS)) expect(rig.joint(joint).every(Number.isFinite)).toBe(true);
      expect(rig.crown[1]).toBeGreaterThan(rig.head[1]);
      expect(rig.crown[1]).toBeGreaterThan(rig.eyes[1]);
      expect(rig.head[1]).toBeGreaterThan(rig.pelvis[1]);
      expect(rig.pelvis[1]).toBeGreaterThan(rig.knees[1]);
    }
  });
});

describe("카메라·자세 판정", () => {
  it("옆·위·뒤·롤에 따라 구도 태그와 위치가 바뀐다", () => {
    const r = with3D();
    r.scene3d!.camera = { ...orbitCamera(defaultScene().camera, 90, 26, 3.9), roll: 22 };
    const side = assemble(r, db.lookup);
    expect(side.request.base).toContain("from side");
    expect(side.request.base).toContain("from above");
    expect(side.request.base).toContain("dutch angle");
    expect(side.request.useCoords).toBe(true);
    r.scene3d!.camera = orbitCamera(defaultScene().camera, 180, 0, 3.9);
    const behind = assemble(r, db.lookup);
    expect(behind.request.base).toContain("from behind");
    expect(behind.request.base).not.toContain("from side");
    expect(behind.request.base).not.toContain("dutch angle");
  });

  it("경계 후보를 보여 주고 사용자 선택·히스테리시스·고정을 적용한다", () => {
    const c = character("A");
    const r = with3D([slot.char(1, c), slot.comp([])]);
    const actors = [{ index: 1 as const, template: c }];
    r.scene3d!.camera = orbitCamera(defaultScene().camera, 60, 2, 9);
    const first = deriveGeometry(r, actors, 1)!;
    r.scene3d!.camera = orbitCamera(defaultScene().camera, 68, 2, 9);
    const held = deriveGeometry(r, actors, 1, first.camera)!;
    const choice = held.choices.find((value) => value.axis === "direction")!;
    expect(choice.options.map((value) => value.label)).toContain("from side");
    expect(held.camera.directionBand).toBe(first.camera.directionBand);
    const composition = r.slots[1];
    if (composition.type !== "composition") throw new Error("구도 슬롯 필요");
    const next = choice.options.find((value) => value.text === "from side")!;
    composition.geometry = { picks: { direction: next.id }, pins: [next] };
    r.scene3d!.camera = orbitCamera(defaultScene().camera, 0, 0, 3.9);
    expect(assemble(r, db.lookup).request.base).toContain("from side");
    composition.geometry = { removed: [next.id] };
    r.scene3d!.camera = orbitCamera(defaultScene().camera, 90, 0, 3.9);
    expect(assemble(r, db.lookup).request.base).not.toContain("from side");
  });

  for (const preset of POSE_PRESETS) it(`${preset.name} 프리셋이 지정한 태그를 출력한다`, () => {
    const r = with3D();
    r.scene3d!.actors[1] = applyPosePreset(defaultActor(1), preset.id);
    const result = assemble(r, db.lookup);
    for (const tag of preset.tags) expect(result.request.characters[0].prompt).toContain(tag);
  });

  it("관절을 크게 바꾸면 프리셋 대신 규칙 판정을 쓴다", () => {
    const r = with3D();
    r.scene3d!.actors[1] = { ...applyPosePreset(defaultActor(1), "salute"), rotations: { leftUpperArm: yawQuat(120) } };
    const prompt = assemble(r, db.lookup).request.characters[0].prompt;
    expect(prompt).not.toContain("salute");
  });
});

describe("프레임과 생성 요청", () => {
  it("프레임 밖 신발을 가리되 핀한 신발은 유지한다", () => {
    const outfit = { name: "의상", wearState: [], parts: { shoes: [t("shoes")] } };
    const r = with3D([slot.char(1, character("A", { baseOutfit: outfit })), slot.comp([])]);
    r.scene3d!.camera = { position: [0, 1.50, 0.75], target: [0, 1.50, 0], fov: 35, roll: 0 };
    const result = assemble(r, db.lookup);
    expect(result.blocks.find((block) => block.key === "char1")?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: "shoes", excluded: "프레임 밖" }),
    ]));
    expect(result.request.characters[0].prompt).not.toContain("shoes");
    outfit.parts.shoes[0].pinned = true;
    expect(assemble(r, db.lookup).request.characters[0].prompt).toContain("shoes");
  });

  it("두 인물을 화면 왼쪽부터 보내고 나이·모델이 아닌 키 차이를 계산한다", () => {
    const r = with3D([
      slot.char(1, character("A", { body: { preset: "", sliders: {}, tags: [], height: { step: "tall", fine: 0 } } })),
      slot.char(2, character("B", { body: { preset: "", sliders: {}, tags: [], height: { step: "short", fine: 0 } } })),
      slot.comp([]),
    ]);
    r.scene3d!.actors[1]!.position = [0.45, 0, 0];
    r.scene3d!.actors[2]!.position = [-0.45, 0, 0];
    const result = assemble(r, db.lookup);
    expect(result.request.base).toContain("height difference");
    expect(result.request.characters.map((c) => c.index)).toEqual([2, 1]);
    const v5 = buildGenerateBody(result.request, 11).parameters.v4_prompt as {
      use_coords: boolean; caption: { char_captions: { centers: { x: number }[] }[] };
    };
    expect(v5.use_coords).toBe(true);
    expect(v5.caption.char_captions[0].centers[0].x).toBeLessThan(v5.caption.char_captions[1].centers[0].x);
    r.slots[2].enabled = false;
    expect(assemble(r, db.lookup).request.useCoords).toBe(false);
  });
});
