import { angle, dot, distance, IDENTITY, length, rotationDistance, sub, UP, unit } from "./math";
import { JOINT_LABELS, poseOf, presetOf, type actorRig } from "./rig";
import type { Actor3D, BodyModel, Vec3 } from "./types";

const PRESET_TOLERANCE_DEGREES = 5;
const BENT_KNEE_DEGREES = 120;
const HORIZONTAL_TORSO_DEGREES = 65;

export function poseTags(
  actor: Actor3D, model: BodyModel, rig: ReturnType<typeof actorRig>, camera: Vec3,
): { tags: string[]; preset: boolean } {
  const preset = presetOf(actor);
  if (preset) {
    const original = preset.models[model].rotations;
    const current = poseOf(actor, model).rotations;
    const moved = Object.keys(JOINT_LABELS).some((joint) =>
      rotationDistance(original[joint] ?? IDENTITY, current[joint] ?? IDENTITY) > PRESET_TOLERANCE_DEGREES);
    if (!moved) return { tags: [...preset.tags], preset: true };
  }

  const y = (joint: Vec3) => joint[1] - rig.ground;
  const thigh = distance(rig.pelvis, rig.knees);
  const calf = distance(rig.knees, rig.ankles);
  const hipHigh = y(rig.pelvis) >= thigh + calf * 0.65;
  const nearFloor = (joint: Vec3) => y(joint) <= calf * 0.25;
  const torso = sub(rig.shoulders, rig.pelvis);
  const tilt = angle(torso, UP);
  const leftKnee = rig.joint("leftLowerLeg");
  const rightKnee = rig.joint("rightLowerLeg");
  const leftFoot = rig.joint("leftFoot");
  const rightFoot = rig.joint("rightFoot");
  const leftHand = rig.joint("leftHand");
  const rightHand = rig.joint("rightHand");
  const kneeAngle = (side: "left" | "right") => angle(
    sub(rig.joint(`${side}UpperLeg`), rig.joint(`${side}LowerLeg`)),
    sub(rig.joint(`${side}Foot`), rig.joint(`${side}LowerLeg`)),
  );

  const tags: string[] = [];
  const floorKnees = Number(nearFloor(leftKnee)) + Number(nearFloor(rightKnee));
  if (tilt >= HORIZONTAL_TORSO_DEGREES && nearFloor(rig.shoulders) && !hipHigh) {
    const face = dot(rig.torsoFront, UP);
    tags.push(face > 0.7 ? "on back" : face < -0.7 ? "on stomach" : "on side");
  } else if (floorKnees === 2 && nearFloor(leftHand) && nearFloor(rightHand)) {
    tags.push("all fours");
  } else if (floorKnees === 2 && !hipHigh) {
    tags.push("kneeling");
  } else if (floorKnees === 1 && !hipHigh) {
    tags.push("on one knee");
  } else if (hipHigh) {
    tags.push(tilt >= 40 && dot(torso, rig.bodyFront) > 0 ? "bent over" : "standing");
  } else if (kneeAngle("left") < BENT_KNEE_DEGREES && kneeAngle("right") < BENT_KNEE_DEGREES) {
    const forward = unit([rig.bodyFront[0], 0, rig.bodyFront[2]]);
    const kneesAhead = dot(sub(rig.knees, rig.pelvis), forward);
    const feetAhead = dot(sub(rig.ankles, rig.pelvis), forward);
    tags.push(nearFloor(leftFoot) && nearFloor(rightFoot) && kneesAhead > feetAhead + calf * 0.3 ? "squatting" : "sitting");
  }

  const raised = Number(leftHand[1] > rig.crown[1]) + Number(rightHand[1] > rig.crown[1]);
  if (raised) tags.push(raised === 2 ? "arms up" : "arm up");
  const shoulderWidth = distance(rig.joint("leftUpperArm"), rig.joint("rightUpperArm"));
  const leftHip = rig.joint("leftUpperLeg");
  const rightHip = rig.joint("rightUpperLeg");
  if (Math.min(distance(leftHand, leftHip), distance(rightHand, rightHip)) < shoulderWidth * 0.4) tags.push("hand on own hip");
  if (distance(leftFoot, rightFoot) > shoulderWidth * 1.5) tags.push("legs apart");
  if (tags.includes("standing") && nearFloor(leftFoot) !== nearFloor(rightFoot) &&
      Math.abs(leftFoot[1] - rightFoot[1]) > calf * 0.5) tags.push("standing on one leg");
  if (length(torso) && tilt > 18 && tilt < 40) tags.push(dot(torso, rig.bodyFront) >= 0 ? "leaning forward" : "leaning back");

  const toCamera = unit(sub(camera, rig.shoulders));
  for (const side of ["left", "right"] as const) {
    const upper = sub(rig.joint(`${side}LowerArm`), rig.joint(`${side}UpperArm`));
    const lower = sub(rig.joint(`${side}Hand`), rig.joint(`${side}LowerArm`));
    if (angle(upper, lower) <= 22.5 && angle(upper, toCamera) <= 22.5) {
      tags.push("reaching towards viewer");
      break;
    }
  }
  return { tags, preset: false };
}
