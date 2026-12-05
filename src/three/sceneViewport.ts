import {
  AmbientLight, Bone, BufferGeometry, Color, DirectionalLight, GridHelper, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Raycaster, Scene, Skeleton,
  SkinnedMesh, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from "three";
import type { Object3D } from "three";
import { CCDIKSolver } from "three/addons/animation/CCDIKSolver.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { OutlineEffect } from "three/addons/effects/OutlineEffect.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { IK_CHAINS, JOINT_LABELS, poseOf, RIGS } from "../core/geometry/rig";
import { IDENTITY, inverseQuat, multiplyQuat, RAD } from "../core/geometry/math";
import type { Actor3D, BodyModel, Camera3D, Quat, Vec3 } from "../core/geometry/types";
import type { CharIndex } from "../core/model";
import femaleAsset from "./models/female.glb?url";
import maleAsset from "./models/male.glb?url";

export type EditorMode = "camera" | "fk" | "ik" | "placement" | "heading";
export type ModelView = { index: CharIndex; model: BodyModel; scale: number; actor: Actor3D };
export interface ViewProps {
  stage: Camera3D;
  aspect: number;
  models: ModelView[];
  active: CharIndex;
  joint: string;
  mode: EditorMode;
  stick: boolean;
  onCamera: (camera: Camera3D) => void;
  onActor: (index: CharIndex, actor: Actor3D) => void;
  onSelect: (index: CharIndex, joint: string) => void;
  onError: (error: string) => void;
  onReady: () => void;
}

interface ModelObjects {
  type: BodyModel;
  root: Group;
  mesh: Object3D;
  markers: Group;
  markerByBone: Map<string, Mesh>;
  byName: Map<string, Bone>;
  sticks: LineSegments;
  material: MeshStandardMaterial;
  markerMaterial: MeshBasicMaterial;
}

const assetURLs = { female: femaleAsset, male: maleAsset };
const loader = new GLTFLoader();
const sources = new Map<BodyModel, Promise<Group>>();

function loadModel(model: BodyModel): Promise<Group> {
  const stored = sources.get(model);
  if (stored) return stored;
  const pending = loader.loadAsync(assetURLs[model]).then((asset) => asset.scene).catch((error) => {
    sources.delete(model);
    throw error;
  });
  sources.set(model, pending);
  return pending;
}

const v3 = (vector: Vector3): Vec3 => vector.toArray();
const targetSphere = new SphereGeometry(0.029, 12, 8);
const lines = [
  ["hips","spine"], ["spine","chest"], ["chest","upperChest"], ["upperChest","neck"], ["neck","head"],
  ...(["left", "right"] as const).flatMap((side) => [
    ["upperChest",`${side}Shoulder`], [`${side}Shoulder`,`${side}UpperArm`],
    [`${side}UpperArm`,`${side}LowerArm`], [`${side}LowerArm`,`${side}Hand`],
    ["hips",`${side}UpperLeg`], [`${side}UpperLeg`,`${side}LowerLeg`], [`${side}LowerLeg`,`${side}Foot`],
    [`${side}Foot`,`${side}Toes`],
  ]),
];

function outline(color: Color) {
  return { color: color.toArray(), alpha: 0.9, thickness: 0.0022 };
}

function toProps(model: ModelObjects, view: ModelView, sticks: boolean, jointMarkers: boolean) {
  const pose = poseOf(view.actor, view.model);
  model.root.position.set(...view.actor.position);
  model.root.position.y += pose.floorOffset * view.scale;
  model.root.rotation.y = view.actor.yaw * RAD;
  model.root.scale.setScalar(view.scale);
  for (const bind of RIGS[view.model].bones) {
    model.byName.get(bind.name)?.quaternion.set(...multiplyQuat(bind.rotation, pose.rotations[bind.name] ?? IDENTITY));
  }
  model.root.updateMatrixWorld(true);
  model.mesh.visible = !sticks;
  model.markers.visible = jointMarkers;
  model.sticks.visible = sticks;
}

export class SceneViewport {
  private readonly renderer: WebGLRenderer;
  private readonly effect: OutlineEffect;
  private readonly scene = new Scene();
  private readonly navigation = new PerspectiveCamera(34, 1, 0.01, 200);
  private readonly camera = new PerspectiveCamera(34, 1, 0.01, 200);
  private readonly orbit: OrbitControls;
  private readonly handle: TransformControls;
  private readonly resize: ResizeObserver;
  private readonly ray = new Raycaster();
  private readonly figures = new Map<CharIndex, ModelObjects>();
  private readonly loading = new Map<CharIndex, BodyModel>();
  private readonly ikTarget = new Bone();
  private readonly ikMesh = new SkinnedMesh();
  private readonly canvas: HTMLCanvasElement;
  private state: ViewProps;
  private syncing = false;
  private disposed = false;
  private drag?: { mode: EditorMode; index: CharIndex; joint: string; position: Vec3; yaw: number };
  private pointer?: [number, number];

  constructor(container: HTMLDivElement, initial: ViewProps) {
    this.state = initial;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setClearColor(0x1e2230);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-label", "3D 출력 프레임");
    container.replaceChildren(this.canvas);
    this.effect = new OutlineEffect(this.renderer, { defaultThickness: 0, defaultAlpha: 0 });
    this.scene.add(new AmbientLight(0xffffff, 1.8));
    const light = new DirectionalLight(0xffffff, 2.5);
    light.position.set(2, 4, 3);
    this.scene.add(light, new GridHelper(10, 20, 0x566277, 0x303849), this.ikTarget);

    this.orbit = new OrbitControls(this.navigation, this.canvas);
    this.orbit.minDistance = 0.12;
    this.orbit.maxDistance = 30;
    this.orbit.minPolarAngle = 0.02;
    this.orbit.maxPolarAngle = Math.PI - 0.02;
    this.orbit.addEventListener("change", this.cameraMoved);

    this.handle = new TransformControls(this.camera, this.canvas);
    this.handle.setSize(0.72);
    this.scene.add(this.handle.getHelper());
    this.handle.addEventListener("dragging-changed", this.dragChanged);
    this.handle.addEventListener("objectChange", this.handleMoved);
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.resize = new ResizeObserver(() => {
      if (!container.clientWidth || !container.clientHeight || this.disposed) return;
      this.renderer.setSize(container.clientWidth, container.clientHeight, false);
      this.render();
    });
    this.resize.observe(container);
    this.setState(initial);
  }

  setState(state: ViewProps) {
    this.state = state;
    this.syncing = true;
    this.navigation.position.set(...state.stage.position);
    this.navigation.fov = state.stage.fov;
    this.navigation.aspect = state.aspect;
    this.navigation.updateProjectionMatrix();
    this.orbit.target.set(...state.stage.target);
    this.orbit.update();
    this.syncing = false;

    for (const [index, model] of this.figures) {
      const current = state.models.find((item) => item.index === index);
      if (!current || current.model !== model.type) this.removeFigure(index, model);
    }
    for (const model of state.models) {
      const objects = this.figures.get(model.index);
      if (!objects) this.ensureFigure(model);
      else if (!this.drag || this.drag.index !== model.index) toProps(objects, model, state.stick, state.mode === "fk" || state.mode === "ik");
    }
    this.attachControl();
    this.render();
  }

  dispose() {
    this.disposed = true;
    this.resize.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.orbit.dispose();
    this.handle.dispose();
    for (const [index, model] of this.figures) this.removeFigure(index, model);
    for (const object of this.scene.children) {
      if (object instanceof GridHelper) object.dispose();
    }
    this.ikMesh.geometry.dispose();
    (this.ikMesh.material as MeshBasicMaterial).dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private ensureFigure(model: ModelView) {
    if (this.loading.get(model.index) === model.model) return;
    this.loading.set(model.index, model.model);
    void loadModel(model.model).then((source) => {
      if (this.disposed || this.loading.get(model.index) !== model.model) return;
      this.loading.delete(model.index);
      const current = this.state.models.find((item) => item.index === model.index && item.model === model.model);
      if (!current) return;
      const root = new Group();
      const mesh = clone(source);
      const byName = new Map<string, Bone>();
      const color = new Color(model.index === 1 ? 0x7bbcff : 0x78e0ba);
      const material = new MeshStandardMaterial({ color: 0x9299a6, roughness: 0.85 });
      material.userData.outlineParameters = outline(color);
      mesh.traverse((object) => {
        if (object instanceof Bone) byName.set(object.name, object);
        if (object instanceof Mesh) {
          object.material = material;
          object.frustumCulled = false;
        }
      });
      if (!byName.has("hips") || !byName.has("head")) throw new Error("GLB 마네킹의 휴머노이드 뼈대를 찾지 못했습니다.");
      const markerMaterial = new MeshBasicMaterial({ color, depthTest: false });
      markerMaterial.userData.outlineParameters = { visible: false };
      const markers = new Group();
      const markerByBone = new Map<string, Mesh>();
      for (const name of Object.keys(JOINT_LABELS)) {
        if (!byName.has(name)) continue;
        const marker = new Mesh(targetSphere, markerMaterial);
        marker.renderOrder = 1;
        marker.userData = { index: model.index, joint: name };
        markers.add(marker);
        markerByBone.set(name, marker);
      }
      const sticks = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color }));
      root.add(mesh);
      this.scene.add(root, markers, sticks);
      this.figures.set(model.index, { type: model.model, root, mesh, byName, markers, markerByBone, sticks, material, markerMaterial });
      this.setState(this.state);
      this.state.onReady();
    }).catch((error) => {
      if (!this.disposed) {
        this.loading.delete(model.index);
        this.state.onError(String(error));
      }
    });
  }

  private removeFigure(index: CharIndex, model: ModelObjects) {
    this.handle.detach();
    this.scene.remove(model.root, model.markers, model.sticks);
    model.material.dispose();
    model.markerMaterial.dispose();
    model.sticks.geometry.dispose();
    (model.sticks.material as LineBasicMaterial).dispose();
    this.figures.delete(index);
  }

  private attachControl() {
    if (this.drag) return;
    const { active, joint, mode } = this.state;
    const objects = this.figures.get(active);
    if (!objects || mode === "camera") { this.handle.detach(); return; }
    if (mode === "fk") {
      const bone = objects.byName.get(joint);
      if (!bone) { this.handle.detach(); return; }
      this.handle.setMode("rotate");
      this.handle.setSpace("local");
      this.handle.showX = this.handle.showY = this.handle.showZ = true;
      this.handle.attach(bone);
    } else if (mode === "ik") {
      const bone = objects.byName.get(joint);
      if (!IK_CHAINS[joint] || !bone) { this.handle.detach(); return; }
      bone.getWorldPosition(this.ikTarget.position);
      this.handle.setMode("translate");
      this.handle.setSpace("world");
      this.handle.showX = this.handle.showY = this.handle.showZ = true;
      this.handle.attach(this.ikTarget);
    } else {
      this.handle.setMode(mode === "heading" ? "rotate" : "translate");
      this.handle.setSpace("world");
      this.handle.showX = this.handle.showZ = mode === "placement";
      this.handle.showY = true;
      this.handle.attach(objects.root);
    }
  }

  private render() {
    if (this.disposed) return;
    this.camera.copy(this.navigation);
    this.camera.rotateZ(this.state.stage.roll * RAD);
    this.camera.updateMatrixWorld(true);
    for (const model of this.figures.values()) {
      const position = new Vector3();
      for (const [name, marker] of model.markerByBone) {
        marker.visible = this.state.mode !== "ik" || !!IK_CHAINS[name];
        model.byName.get(name)?.getWorldPosition(marker.position);
      }
      if (model.sticks.visible) {
        const points = lines.flatMap(([a, b]) => {
          const start = model.byName.get(a);
          const end = model.byName.get(b);
          return start && end ? [start.getWorldPosition(position).clone(), end.getWorldPosition(position).clone()] : [];
        });
        model.sticks.geometry.setFromPoints(points);
        model.sticks.geometry.computeBoundingSphere();
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.effect.renderOutline(this.scene, this.camera);
  }

  private cameraMoved = () => {
    if (this.syncing) return;
    this.render();
    this.state.onCamera({ ...this.state.stage, position: v3(this.navigation.position), target: v3(this.orbit.target) });
  };

  private onPointerDown = (event: PointerEvent) => {
    this.pointer = [event.clientX, event.clientY];
  };

  private onPointerUp = (event: PointerEvent) => {
    if (event.button !== 0 || !this.pointer || this.drag ||
        Math.hypot(event.clientX - this.pointer[0], event.clientY - this.pointer[1]) > 4) return;
    const box = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), this.camera);
    const markers = [...this.figures.values()].flatMap((model) => model.markers.visible ? [...model.markerByBone.values()].filter((m) => m.visible) : []);
    const hit = this.ray.intersectObjects(markers, false)[0]?.object;
    if (hit) this.state.onSelect(hit.userData.index, hit.userData.joint);
  };

  private dragChanged = (event: { value: unknown }) => {
    const active = Boolean(event.value);
    this.orbit.enabled = !active;
    if (active) {
      const { active: index, joint, mode } = this.state;
      const actor = this.state.models.find((model) => model.index === index)?.actor;
      if (actor) this.drag = { mode, index, joint, position: actor.position, yaw: actor.yaw };
    } else {
      const was = this.drag;
      if (was) this.emitActor(was);
      this.drag = undefined;
    }
  };

  private handleMoved = () => {
    if (!this.drag) return;
    this.emitActor(this.drag);
    this.render();
  };

  private emitActor(drag: NonNullable<SceneViewport["drag"]>) {
    const view = this.state.models.find((model) => model.index === drag.index);
    const objects = this.figures.get(drag.index);
    if (!view || !objects) return;
    const actor = view.actor;
    if (drag.mode === "placement") {
      const position = v3(objects.root.position);
      const floor = poseOf(actor, view.model).floorOffset * view.scale;
      this.state.onActor(drag.index, { ...actor, position: [position[0], position[1] - floor, position[2]] });
    } else if (drag.mode === "heading") {
      const forward = new Vector3(0, 0, 1).applyQuaternion(objects.root.quaternion);
      this.state.onActor(drag.index, { ...actor, yaw: Math.atan2(forward.x, forward.z) / RAD });
    } else if (drag.mode === "fk" || drag.mode === "ik") {
      const selected = objects.byName.get(drag.joint);
      if (!selected) return;
      const rotationNames = drag.mode === "ik" ? this.solveIk(objects, selected) : [drag.joint];
      const rotations = { ...actor.rotations };
      for (const name of rotationNames) {
        const base = RIGS[view.model].bones.find((bone) => bone.name === name);
        const live = objects.byName.get(name);
        if (base && live) rotations[name] = multiplyQuat(inverseQuat(base.rotation), live.quaternion.toArray() as Quat);
      }
      this.state.onActor(drag.index, { ...actor, rotations });
    }
  }

  private solveIk(objects: ModelObjects, effector: Bone): string[] {
    const chain = IK_CHAINS[effector.name];
    if (!chain) return [];
    const links: Bone[] = [];
    for (let parent = effector.parent; parent instanceof Bone; parent = parent.parent) {
      links.push(parent);
      if (parent.name === chain[1]) break;
    }
    if (links.at(-1)?.name !== chain[1]) return [];
    this.ikMesh.skeleton = new Skeleton([this.ikTarget, effector, ...links]);
    const solver = new CCDIKSolver(this.ikMesh, [{ target: 0, effector: 1, links: links.map((_, index) => ({ index: index + 2 })), iteration: 5, maxAngle: 0.35 }]);
    this.ikTarget.updateMatrixWorld(true);
    objects.root.updateMatrixWorld(true);
    solver.update();
    this.ikMesh.skeleton.dispose();
    return links.map((bone) => bone.name);
  }
}
