import type { CharIndex, CharacterTemplate, GenSettings } from "../model";
import { add, clamp, length, RAD, sub } from "./math";
import type { Actor3D, Camera3D, Scene3D, Vec3 } from "./types";

export function defaultActor(index: CharIndex, two = false): Actor3D {
  return { position: [index === 1 ? (two ? -0.55 : 0) : 0.55, 0, 0], yaw: 0, rotations: {}, presetId: "standing" };
}

export function defaultScene(two = false): Scene3D {
  return { version: 1, camera: { position: [0, 1.15, 3.9], target: [0, 0.9, 0], fov: 34, roll: 0 },
    actors: { 1: defaultActor(1, two), 2: defaultActor(2, two) } };
}

export function heightScale(character: CharacterTemplate): number {
  const height = character.body.height;
  return Number((({ short: 0.9, normal: 1, tall: 1.1 }[height.step] ?? 1) + height.fine).toFixed(2));
}

export function viewAspect(settings: Pick<GenSettings, "width" | "height">): number {
  return settings.width > 0 && settings.height > 0 ? settings.width / settings.height : 1;
}

export function cameraAngles(camera: Camera3D) {
  const [x, y, z] = sub(camera.position, camera.target);
  return { yaw: Math.atan2(x, z) / RAD, pitch: Math.atan2(y, Math.hypot(x, z)) / RAD, distance: length([x,y,z]) };
}

export function orbitCamera(camera: Camera3D, yaw: number, pitch: number, distance: number): Camera3D {
  const a = yaw * RAD;
  const b = clamp(pitch, -89, 89) * RAD;
  const r = clamp(distance, 0.1, 30);
  const offset: Vec3 = [r * Math.cos(b) * Math.sin(a), r * Math.sin(b), r * Math.cos(b) * Math.cos(a)];
  return { ...camera, position: add(camera.target, offset) };
}

function vector(value: unknown): value is Vec3 {
  return Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "number" && Number.isFinite(v));
}

export function validScene(value: unknown): value is Scene3D {
  if (!value || typeof value !== "object") return false;
  const scene = value as Partial<Scene3D>;
  const c = scene.camera;
  if (scene.version !== 1 || !c || !vector(c.position) || !vector(c.target) || length(sub(c.position, c.target)) < 0.01
      || !Number.isFinite(c.fov) || c.fov <= 0 || c.fov >= 180 || !Number.isFinite(c.roll)) return false;
  if (!scene.actors || typeof scene.actors !== "object" || Array.isArray(scene.actors)) return false;
  return Object.values(scene.actors).every((actor) => actor && vector(actor.position) && Number.isFinite(actor.yaw) &&
    (actor.floorOffset === undefined || Number.isFinite(actor.floorOffset)) && actor.rotations && Object.values(actor.rotations).every((q) =>
      Array.isArray(q) && q.length === 4 && q.every((n) => typeof n === "number" && Number.isFinite(n)) && Math.abs(Math.hypot(...q) - 1) < 0.01,
    ));
}
