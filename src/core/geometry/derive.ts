import type { BodyRegion, CharIndex, CharacterTemplate, SceneRecipe } from "../model";
import { add, angle, clamp, cross, dot, length, midpoint, projector, RAD, sub, UP, unit, type Projection } from "./math";
import { actorRig } from "./rig";
import { defaultActor, heightScale } from "./scene";
import { poseTags } from "./poseRules";
import type { ActorGeometry, GeometryChoice, GeometryResult, GeometryTerm, Vec3 } from "./types";

const DIRECTION_BREAKS = [22.5, 67.5, 112.5, 157.5];
const ELEVATION_BREAKS = [-15, 15];
const HYSTERESIS = 5;
const SHOTS = ["close-up", "portrait", "upper body", "cowboy shot", "full body"] as const;
export const BODY_REGIONS: BodyRegion[] = ["hairTop", "face", "eyes", "neck", "chest", "arms", "hands", "waist", "hips", "thighs", "knees", "calves", "feet", "back", "wholeBody"];

function term(axis: string, text: string, extra: Partial<GeometryTerm> = {}): GeometryTerm {
  return { axis, id: `${axis}:${text}`, label: text, text, ...extra };
}

function chooseBand(
  axis: string, value: number, cuts: number[], options: GeometryTerm[], previous: number | undefined,
  picked: string | undefined,
): { band: number; choice: GeometryChoice } {
  const natural = cuts.filter((cut) => value > cut).length;
  const boundary = cuts.findIndex((cut) => Math.abs(value - cut) <= HYSTERESIS);
  const neighbors = boundary < 0 ? [natural] : [boundary, boundary + 1];
  const user = neighbors.find((index) => options[index].id === picked);
  const band = user ?? (previous !== undefined && neighbors.includes(previous) ? previous : natural);
  return { band, choice: {
    axis, selected: options[band], options: neighbors.map((index) => options[index]),
    confidence: boundary < 0 ? 1 : Math.abs(value - cuts[boundary]) / HYSTERESIS * 0.59,
  } };
}

function frames(rig: ReturnType<typeof actorRig>, project: (point: Vec3) => Projection) {
  const bone = rig.joint;
  const midpointOf = (a: string, b: string) => midpoint(bone(a), bone(b));
  const points: Record<Exclude<BodyRegion, "wholeBody">, Vec3[]> = {
    hairTop: [rig.crown, midpoint(rig.head, rig.crown)],
    face: [rig.head, rig.eyes, midpoint(rig.head, rig.eyes)],
    eyes: [rig.eyes, bone("leftEye"), bone("rightEye")],
    neck: [bone("neck"), midpoint(rig.shoulders, rig.head)],
    chest: [rig.shoulders, bone("chest"), bone("upperChest")],
    arms: [bone("leftLowerArm"), bone("rightLowerArm"),
      midpointOf("leftUpperArm", "leftLowerArm"), midpointOf("rightUpperArm", "rightLowerArm"),
      midpointOf("leftLowerArm", "leftHand"), midpointOf("rightLowerArm", "rightHand")],
    hands: [bone("leftHand"), bone("rightHand")],
    waist: [bone("spine"), midpoint(bone("spine"), rig.pelvis)],
    hips: [rig.pelvis, bone("leftUpperLeg"), bone("rightUpperLeg")],
    thighs: [midpointOf("leftUpperLeg", "leftLowerLeg"), midpointOf("rightUpperLeg", "rightLowerLeg")],
    knees: [bone("leftLowerLeg"), bone("rightLowerLeg")],
    calves: [midpointOf("leftLowerLeg", "leftFoot"), midpointOf("rightLowerLeg", "rightFoot")],
    feet: [bone("leftFoot"), bone("rightFoot"), bone("leftToes"), bone("rightToes")],
    back: [bone("chest"), bone("spine")],
  };
  const projected = Object.fromEntries(Object.entries(points).map(([region, list]) => [region, list.map(project)])) as Record<Exclude<BodyRegion,"wholeBody">, Projection[]>;
  const visible: BodyRegion[] = Object.entries(projected).filter(([, list]) => list.some((p) => p.inFrame)).map(([region]) => region as BodyRegion);
  if (visible.length) visible.push("wholeBody");
  const all = Object.values(projected).flat();
  const line = [project(rig.crown), project(rig.eyes), project(rig.shoulders), project(bone("spine")), project(rig.knees),
    ...projected.feet];
  const y = line.filter((p) => p.depth > 0.01).map((p) => p.y);
  const height = y.length > 1 ? Math.max(...y) - Math.min(...y) : 0;
  return { projected, visible, all, height };
}

function looks(rig: ReturnType<typeof actorRig>, camera: Vec3, faceInFrame: boolean) {
  const relative = sub(camera, rig.eyes);
  const vision = rig.headFront;
  const torsoAway = angle(rig.torsoFront, sub(camera, rig.shoulders)) >= 112.5;
  const bodyAngle = angle(rig.bodyFront, relative);
  const body = bodyAngle <= 22.5 ? "facing viewer" : bodyAngle >= 157.5 ? "facing away" : undefined;
  const direction = angle(vision, relative);
  if (!faceInFrame || direction > 90) return { body, torsoAway, lookingBack: false };
  if (direction <= 20) return { gaze: torsoAway ? "looking back" : "looking at viewer", body, torsoAway, lookingBack: torsoAway };
  const visionHorizontal: Vec3 = [vision[0], 0, vision[2]];
  const cameraHorizontal: Vec3 = [relative[0], 0, relative[2]];
  const pitch = Math.atan2(vision[1], length(visionHorizontal)) - Math.atan2(relative[1], length(cameraHorizontal));
  const yaw = length(visionHorizontal) && length(cameraHorizontal) ? angle(visionHorizontal, cameraHorizontal) * RAD : 0;
  const gaze = Math.abs(pitch) > yaw ? (pitch > 0 ? "looking up" : "looking down") : "looking to the side";
  return { gaze, body, torsoAway, lookingBack: false };
}

export function deriveGeometry(
  recipe: SceneRecipe,
  characters: { index: CharIndex; template: CharacterTemplate; description?: string }[],
  aspect: number,
  previous?: GeometryResult["camera"],
): GeometryResult | undefined {
  const scene = recipe.scene3d;
  const composition = recipe.slots.find((slot) => slot.type === "composition" && slot.enabled);
  if (!scene || recipe.sheetLayout || composition?.type !== "composition" || characters.length === 0) return undefined;

  const terms: GeometryTerm[] = [];
  const choices: GeometryChoice[] = [];
  const actors: GeometryResult["actors"] = {};
  const project = projector(scene.camera, aspect);
  const allModels = characters.map(({ index, template, description }) => {
    const actor = scene.actors[index] ?? defaultActor(index, characters.length > 1);
    const rig = actorRig(actor, template.model, heightScale(template));
    const frame = frames(rig, project);
    const center = project(rig.shoulders);
    const look = looks(rig, scene.camera.position, frame.visible.includes("face"));
    const onScreen = frame.all.some((point) => point.inFrame);
    actors[index] = { x: center.x, y: center.y, onScreen, visible: frame.visible, rear: look.torsoAway, lookingBack: look.lookingBack };
    return { actor, index, template, description, rig, frame, look, center, onScreen };
  });
  const models = allModels.filter((model) => model.onScreen);
  if (models.length === 0) return {
    actors, terms, choices, camera: { directionBand: 0, elevationBand: 1, yaw: 0, elevation: 0 },
  };

  const eyeLevel = models.length > 1 ? midpoint(models[0].rig.eyes, models[1].rig.eyes) : models[0].rig.eyes;
  const averageFront = models.length > 1 ? add(models[0].rig.bodyFront, models[1].rig.bodyFront) : models[0].rig.bodyFront;
  const flat = unit([averageFront[0], 0, averageFront[2]]);
  const fallback = models[0].rig.bodyFront;
  const facing = length(flat) > 1e-6 ? flat : unit([fallback[0], 0, fallback[2]]);
  const relative = sub(scene.camera.position, eyeLevel);
  const lateral = unit([relative[0], 0, relative[2]]);
  const signed = Math.atan2(dot(lateral, cross(UP, facing)), dot(lateral, facing)) / RAD;
  const elevation = Math.atan2(relative[1], Math.hypot(relative[0], relative[2])) / RAD;
  const left = signed >= 0 ? "left" : "right";
  const their = models.length === 1 ? (models[0].template.model === "male" ? "his" : "her") : "their";
  const direction = [
    term("direction", "정면", { text: undefined }),
    term("direction", `Seen from a three-quarter angle on ${their} ${left} side.`, { sentence: true, label: "앞 사선" }),
    term("direction", "from side"),
    term("direction", `Seen from behind at an angle, over ${their} ${left} shoulder.`, { sentence: true, label: "뒤 사선" }),
    term("direction", "from behind"),
  ];
  const elevationWeight = 1.1 + clamp((Math.abs(elevation) - 15) / 45) * 0.3;
  const vertical = [
    term("elevation", "from below", { weight: elevationWeight }),
    term("elevation", "눈높이", { text: undefined }),
    term("elevation", "from above", { weight: elevationWeight }),
  ];
  const dir = chooseBand("direction", Math.abs(signed), DIRECTION_BREAKS, direction, previous?.directionBand, composition.geometry?.picks?.direction);
  const elev = chooseBand("elevation", elevation, ELEVATION_BREAKS, vertical, previous?.elevationBand, composition.geometry?.picks?.elevation);
  choices.push(dir.choice, elev.choice);
  if (dir.band === 3) terms.push(term("direction-rear", "from behind"));
  terms.push(dir.choice.selected, elev.choice.selected);
  if (Math.abs(scene.camera.roll) >= 10) terms.push(term("roll", "dutch angle"));

  let shot = -1;
  let wide = models.length === allModels.length;
  let headCut = false;
  let feetCut = false;
  for (const { rig, actor, template, index, frame, look } of models) {
    const has = (region: BodyRegion) => frame.visible.includes(region);
    const subjectShot = has("feet") ? 4 : has("knees") || has("calves") ? 3 : has("waist") || has("hips") || has("thighs") ? 2 :
      has("chest") || has("neck") ? 1 : 0;
    shot = Math.max(subjectShot, shot);
    wide = wide && subjectShot === 4 && frame.height < 0.4 && project(rig.crown).inFrame;
    headCut ||= !project(rig.crown).inFrame;
    feetCut ||= !frame.projected.feet.every((p) => p.inFrame);
    if (look.body) terms.push(term(`body-${index}`, look.body, { character: index }));
    if (look.gaze) terms.push(term(`gaze-${index}`, look.gaze, { character: index }));
    const pose = poseTags(actor, template.model, rig, scene.camera.position);
    for (const tag of pose.tags) terms.push(term(`pose-${index}`, tag, { character: index }));
  }
  if (shot >= 0) terms.unshift(term("shot", wide ? "wide shot" : SHOTS[shot]));
  if (headCut) terms.push(term("head-crop", "head out of frame"));
  if (feetCut) terms.push(term("feet-crop", "feet out of frame"));
  if (models.length === 2) {
    const [tall, short] = [...models].sort((a, b) => b.rig.height - a.rig.height);
    const ratio = tall.rig.height / short.rig.height;
    if (ratio >= 1.12) {
      terms.push(term("height-difference", "height difference"));
      const noun = (model: typeof tall) => model.template.model === "male" ? "boy" : "girl";
      let subject = tall.description ?? `the ${noun(tall)}`;
      let other = short.description ?? `the ${noun(short)}`;
      if (subject === other) {
        subject = `the ${noun(tall)} on the ${tall.center.x <= short.center.x ? "left" : "right"}`;
        other = `the ${noun(short)} on the ${tall.center.x <= short.center.x ? "right" : "left"}`;
      }
      const sentence = `${subject[0].toUpperCase()}${subject.slice(1)} is a head taller than ${other}.`;
      terms.push(term("height-sentence", sentence, { sentence: true }));
    }
    if (ratio >= 1.35) terms.push(term("size-difference", "size difference"));
  }

  const overrides = composition.geometry;
  const pins = (overrides?.pins ?? []).filter((pin) => !pin.character || !!actors[pin.character]);
  const removed = new Set(overrides?.removed);
  const frozen = new Set(pins.map((pin) => pin.axis));
  return {
    actors, choices, camera: { directionBand: dir.band, elevationBand: elev.band, yaw: signed, elevation },
    terms: [...terms.filter((value) => !removed.has(value.id) && !frozen.has(value.axis)), ...pins],
  };
}

export function v5Center(actor: ActorGeometry): { x: number; y: number } {
  const fit = (value: number) => Number(clamp(value).toFixed(3));
  return { x: fit(actor.x), y: fit(actor.y) };
}
