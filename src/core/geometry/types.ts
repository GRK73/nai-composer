import type { BodyRegion, CharIndex } from "../model";

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type BodyModel = "female" | "male";

export interface Camera3D {
  position: Vec3;
  target: Vec3;
  fov: number;
  roll: number;
}

export interface Actor3D {
  position: Vec3;
  yaw: number;
  rotations: Record<string, Quat>;
  floorOffset?: number;
  presetId?: string;
}

export interface Scene3D {
  version: 1;
  camera: Camera3D;
  actors: Partial<Record<CharIndex, Actor3D>>;
}

export interface GeometryTerm {
  id: string;
  axis: string;
  label: string;
  text?: string;
  sentence?: boolean;
  character?: CharIndex;
  weight?: number;
}

export interface GeometryOverride {
  pins?: GeometryTerm[];
  removed?: string[];
  picks?: Record<string, string>;
}

export interface GeometryChoice {
  axis: string;
  selected: GeometryTerm;
  options: GeometryTerm[];
  confidence: number;
}

export interface ActorGeometry {
  x: number;
  y: number;
  onScreen: boolean;
  visible: BodyRegion[];
  rear: boolean;
  lookingBack: boolean;
}

export interface GeometryResult {
  actors: Partial<Record<CharIndex, ActorGeometry>>;
  terms: GeometryTerm[];
  choices: GeometryChoice[];
  camera: { directionBand: number; elevationBand: number; yaw: number; elevation: number };
}
