import type { Camera3D, Quat, Vec3 } from "./types";

export const RAD = Math.PI / 180;
export const IDENTITY: Quat = [0, 0, 0, 1];
export const UP: Vec3 = [0, 1, 0];
export const FRONT: Vec3 = [0, 0, 1];
export const ORIGIN: Vec3 = [0, 0, 0];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (v: Vec3, length: number): Vec3 => [v[0] * length, v[1] * length, v[2] * length];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
export const length = (v: Vec3): number => Math.hypot(...v);
export const unit = (v: Vec3): Vec3 => mul(v, 1 / (length(v) || 1));
export const midpoint = (a: Vec3, b: Vec3): Vec3 => mul(add(a, b), 0.5);
export const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value));
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));

export function angle(a: Vec3, b: Vec3): number {
  return Math.acos(clamp(dot(unit(a), unit(b)), -1, 1)) / RAD;
}

export function multiplyQuat(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function inverseQuat([x, y, z, w]: Quat): Quat {
  return [-x, -y, -z, w];
}

export function rotate(v: Vec3, [x, y, z, w]: Quat): Vec3 {
  const axis: Vec3 = [x, y, z];
  const t = mul(cross(axis, v), 2);
  return add(v, add(mul(t, w), cross(axis, t)));
}

export function yawQuat(degrees: number): Quat {
  const half = degrees * RAD / 2;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

export function rotationDistance(a: Quat, b: Quat): number {
  const cosine = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(clamp(cosine)) / RAD;
}

export interface Projection { x: number; y: number; depth: number; inFrame: boolean }

/** PerspectiveCamera와 같은 수직 FOV, look-at 기준 프레임과 로컬 Z축 롤. */
export function projector(camera: Camera3D, aspect: number): (point: Vec3) => Projection {
  const forward = unit(sub(camera.target, camera.position));
  const horizontal = cross(forward, UP);
  const right = length(horizontal) > 1e-8 ? unit(horizontal) : [1, 0, 0] as Vec3;
  const up = unit(cross(right, forward));
  const roll = camera.roll * RAD;
  const xAxis = add(mul(right, Math.cos(roll)), mul(up, Math.sin(roll)));
  const yAxis = add(mul(up, Math.cos(roll)), mul(right, -Math.sin(roll)));
  const halfHeight = Math.tan(camera.fov * RAD / 2);
  return (point) => {
    const v = sub(point, camera.position);
    const depth = dot(v, forward);
    if (depth <= 0.01) return { x: 0.5, y: 0.5, depth, inFrame: false };
    const normY = depth * halfHeight;
    const x = 0.5 + dot(v, xAxis) / (2 * normY * aspect);
    const y = 0.5 - dot(v, yAxis) / (2 * normY);
    return { x, y, depth, inFrame: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  };
}
