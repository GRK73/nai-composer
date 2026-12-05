import rigData from "../../data/geometry/rigs.json";
import poseData from "../../data/geometry/poses.json";
import { add, IDENTITY, inverseQuat, midpoint, mul, multiplyQuat, ORIGIN, rotate, yawQuat } from "./math";
import type { Actor3D, BodyModel, Quat, Vec3 } from "./types";

interface BindBone { name: string; parent: string | null; position: Vec3; rotation: Quat }
interface Rig { bones: BindBone[]; height: number }
interface Pose { rotations: Record<string, Quat>; floorOffset: number }
export interface PosePreset { id: string; name: string; tags: string[]; source: string; models: Record<BodyModel, Pose> }
interface WorldBone { position: Vec3; rotation: Quat }

export const RIGS = rigData as unknown as Record<BodyModel, Rig>;
export const POSE_PRESETS = poseData as unknown as PosePreset[];

export const JOINT_LABELS: Record<string, string> = {
  hips: "골반", spine: "허리", chest: "가슴", upperChest: "상체", neck: "목", head: "머리",
  leftShoulder: "왼 쇄골", rightShoulder: "오른 쇄골",
  leftUpperArm: "왼 어깨", rightUpperArm: "오른 어깨",
  leftLowerArm: "왼 팔꿈치", rightLowerArm: "오른 팔꿈치",
  leftHand: "왼 손목", rightHand: "오른 손목",
  leftUpperLeg: "왼 고관절", rightUpperLeg: "오른 고관절",
  leftLowerLeg: "왼 무릎", rightLowerLeg: "오른 무릎",
  leftFoot: "왼 발목", rightFoot: "오른 발목",
};

export const IK_CHAINS: Record<string, [string, string]> = {
  leftHand: ["leftLowerArm", "leftUpperArm"], rightHand: ["rightLowerArm", "rightUpperArm"],
  leftFoot: ["leftLowerLeg", "leftUpperLeg"], rightFoot: ["rightLowerLeg", "rightUpperLeg"],
};

export function presetOf(actor: Actor3D): PosePreset | undefined {
  return POSE_PRESETS.find((preset) => preset.id === actor.presetId);
}

export function poseOf(actor: Actor3D, model: BodyModel): Pose {
  const preset = presetOf(actor)?.models[model];
  return { rotations: { ...preset?.rotations, ...actor.rotations }, floorOffset: actor.floorOffset ?? preset?.floorOffset ?? 0 };
}

export function applyPosePreset(actor: Actor3D, presetId: string): Actor3D {
  return { ...actor, presetId, rotations: {}, floorOffset: undefined };
}

function worldBones(rig: Rig, model: BodyModel, actor: Actor3D, scale: number): Record<string, WorldBone> {
  const pose = poseOf(actor, model);
  const root = { position: add(actor.position, [0, pose.floorOffset * scale, 0]), rotation: yawQuat(actor.yaw) };
  const world: Record<string, WorldBone> = {};
  for (const bone of rig.bones) {
    const parent = bone.parent ? world[bone.parent] ?? root : root;
    world[bone.name] = {
      position: add(parent.position, rotate(mul(bone.position, scale), parent.rotation)),
      rotation: multiplyQuat(parent.rotation, multiplyQuat(bone.rotation, pose.rotations[bone.name] ?? IDENTITY)),
    };
  }
  return world;
}

const restActor: Actor3D = { position: ORIGIN, yaw: 0, rotations: {}, floorOffset: 0 };
const REST = {
  female: worldBones(RIGS.female, "female", restActor, 1),
  male: worldBones(RIGS.male, "male", restActor, 1),
};

export function actorRig(actor: Actor3D, model: BodyModel, scale: number) {
  const rig = RIGS[model];
  const world = worldBones(rig, model, actor, scale);
  const joint = (name: string): Vec3 => world[name].position;
  const delta = (name: string): Quat => multiplyQuat(world[name].rotation, inverseQuat(REST[model][name].rotation));
  const head = joint("head");
  const eyes = midpoint(joint("leftEye"), joint("rightEye"));
  const shoulders = midpoint(joint("leftUpperArm"), joint("rightUpperArm"));
  const ankles = midpoint(joint("leftFoot"), joint("rightFoot"));
  const pelvis = midpoint(joint("leftUpperLeg"), joint("rightUpperLeg"));
  const knees = midpoint(joint("leftLowerLeg"), joint("rightLowerLeg"));
  const restCrown = rig.height - REST[model].head.position[1];
  return {
    world, joint, head, eyes, shoulders, ankles, pelvis, knees, height: rig.height * scale,
    crown: add(head, rotate([0, restCrown * scale, 0], delta("head"))),
    torsoFront: rotate([0,0,1], delta("chest")),
    headFront: rotate([0,0,1], delta("head")),
    bodyFront: rotate([0,0,1], delta("hips")),
    ground: actor.position[1],
  };
}
