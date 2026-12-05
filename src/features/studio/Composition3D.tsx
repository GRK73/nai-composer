import { lazy, Suspense, useState } from "react";
import { BODY_REGIONS } from "../../core/geometry/derive";
import { cameraAngles, defaultActor, defaultScene, heightScale, orbitCamera, viewAspect } from "../../core/geometry/scene";
import { applyPosePreset, IK_CHAINS, JOINT_LABELS, POSE_PRESETS } from "../../core/geometry/rig";
import type { Actor3D, Camera3D, GeometryOverride, GeometryTerm } from "../../core/geometry/types";
import { type CharIndex, type Slot, isPlaceholder } from "../../core/model";
import { useStudio } from "../../store/studio";
import type { EditorMode } from "../../three/sceneViewport";
import { slotTitle } from "./slotMeta";

const Preview = lazy(() => import("./SceneViewport"));
const MODES: [EditorMode, string][] = [
  ["camera", "카메라"], ["fk", "관절 회전"], ["ik", "손발 끌기"], ["placement", "인물 이동"], ["heading", "인물 회전"],
];
const REGION_NAMES = ["머리 위", "얼굴", "눈", "목", "가슴", "팔", "손", "허리", "골반", "허벅지", "무릎", "종아리", "발", "등", "몸 전체"];

function Slider({ label, min, max, step = 1, value, change, unit = "°" }: {
  label: string; min: number; max: number; step?: number; value: number; change: (value: number) => void; unit?: string;
}) {
  return <label>{label}
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(e.target.valueAsNumber)} />
    <output>{Number(value.toFixed(2))}{unit}</output>
  </label>;
}

export function Composition3D({ slot }: { slot: Extract<Slot, { type: "composition" }> }) {
  const recipe = useStudio((s) => s.recipe);
  const result = useStudio((s) => s.result);
  const setScene = useStudio((s) => s.setScene3D);
  const setOverrides = useStudio((s) => s.setGeometryOverride);
  const toggleSlot = useStudio((s) => s.toggleSlotEnabled);
  const [active, setActive] = useState<CharIndex>(1);
  const [joint, setJoint] = useState("head");
  const [mode, setMode] = useState<EditorMode>("camera");
  const [stick, setStick] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const scene = recipe.scene3d;
  const actors = recipe.slots.filter((candidate): candidate is Extract<Slot, {type: "character"}> =>
    candidate.type === "character" && candidate.enabled && !isPlaceholder(candidate.source));
  const selected = actors.find((actor) => actor.index === active) ?? actors[0];
  const selectedIndex = selected?.index ?? 1;
  const geometry = result.geometry;
  const overrides = slot.geometry ?? {};
  const pins = overrides.pins ?? [];
  const removed = overrides.removed ?? [];

  const updateCamera = (camera: Camera3D) => {
    const state = useStudio.getState().recipe.scene3d;
    if (state) setScene({ ...state, camera });
  };
  const updateActor = (index: CharIndex, actor: Actor3D) => {
    const state = useStudio.getState().recipe.scene3d;
    if (state) setScene({ ...state, actors: { ...state.actors, [index]: actor } });
  };
  const setModeAndJoint = (next: EditorMode) => {
    if (next === "ik" && !IK_CHAINS[joint]) setJoint("leftHand");
    setMode(next);
  };
  const override = (patch: Partial<GeometryOverride>) => setOverrides({ ...overrides, ...patch });
  const pin = (value: GeometryTerm) => {
    if (pins.some((item) => item.id === value.id)) override({ pins: pins.filter((item) => item.id !== value.id) });
    else override({ pins: [...pins.filter((item) => item.axis !== value.axis), value] });
  };
  const remove = (value: GeometryTerm) => override({
    pins: pins.filter((item) => item.id !== value.id),
    removed: [...new Set([...removed, value.id])],
  });

  return <div className="form composition-3d">
    <div className="row">
      <label className="check">
        <input type="checkbox" checked={!!scene} disabled={!scene && !actors.length} onChange={(e) => {
          setLoaded(false);
          setError("");
          setScene(e.target.checked ? defaultScene(actors.length > 1) : undefined);
        }} />3D 구도 사용
      </label>
      {!slot.enabled && scene && <small className="muted">구도 슬롯을 켜면 3D 판정이 프롬프트에 들어갑니다.</small>}
    </div>

    {scene && <>
      <div className="row" aria-label="3D 편집 모드">
        {MODES.map(([key, label]) => <button key={key} aria-pressed={mode === key} className={mode === key ? "on" : ""}
          onClick={() => setModeAndJoint(key)}>{label}</button>)}
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={stick} onChange={(e) => setStick(e.target.checked)} />선 표시</label>
        <span className="muted small">왼쪽 드래그로 회전 · 오른쪽 드래그로 이동 · 휠로 거리 조정</span>
      </div>
      <div tabIndex={0} className="scene-focus" onKeyDown={(e) => {
        if (e.key.toLowerCase() === "x") { e.preventDefault(); setMode("placement"); }
        if (e.key.toLowerCase() === "d" && selected && mode !== "camera") { e.preventDefault(); toggleSlot(selected.id); }
        if (e.key === "Escape") setMode("camera");
      }}>
        <Suspense fallback={<p role="status">3D 편집기를 불러오는 중…</p>}>
          <Preview stage={scene.camera} aspect={viewAspect(result.request.settings)} active={selectedIndex} joint={joint} mode={mode} stick={stick}
            models={actors.flatMap((item) => isPlaceholder(item.source) ? [] : [{
              index: item.index, model: item.source.data.model, scale: heightScale(item.source.data),
              actor: scene.actors[item.index] ?? defaultActor(item.index, actors.length > 1),
            }])}
            onCamera={updateCamera} onActor={updateActor} onSelect={(index, name) => {
              setActive(index); setJoint(name);
            }} onError={setError} onReady={() => setLoaded(true)} />
        </Suspense>
      </div>
      {!loaded && !error && <p role="status" className="small muted">마네킹을 불러오는 중…</p>}
      {error && <p role="alert" className="small error">{error}</p>}
      {mode === "camera" && (() => {
        const camera = scene.camera;
        const angles = cameraAngles(camera);
        return <div className="camera-controls">
          <Slider label="카메라 좌우" min={-180} max={180} value={angles.yaw} change={(yaw) => updateCamera(orbitCamera(camera, yaw, angles.pitch, angles.distance))} />
          <Slider label="카메라 상하" min={-89} max={89} value={angles.pitch} change={(pitch) => updateCamera(orbitCamera(camera, angles.yaw, pitch, angles.distance))} />
          <Slider label="카메라 거리" min={0.2} max={16} step={0.05} unit="m" value={angles.distance} change={(distance) => updateCamera(orbitCamera(camera, angles.yaw, angles.pitch, distance))} />
          <Slider label="카메라 기울기" min={-90} max={90} value={camera.roll} change={(roll) => updateCamera({ ...camera, roll })} />
          <Slider label="수직 화각" min={15} max={110} value={camera.fov} change={(fov) => updateCamera({ ...camera, fov })} />
          <button onClick={() => updateCamera(defaultScene(actors.length > 1).camera)}>카메라 초기화</button>
        </div>;
      })()}

      {selected && (() => {
        const actor = scene.actors[selectedIndex] ?? defaultActor(selectedIndex, actors.length > 1);
        const keys = mode === "ik" ? Object.keys(IK_CHAINS) : Object.keys(JOINT_LABELS);
        return <div className="form">
          <div className="row">
            <label>편집할 인물
              <select value={selectedIndex} onChange={(e) => setActive(e.target.value === "2" ? 2 : 1)}>
                {actors.map((value) => <option key={value.id} value={value.index}>{slotTitle(value)}</option>)}
              </select>
            </label>
            <label>자세 프리셋
              <select value={actor.presetId ?? ""} onChange={(e) => {
                if (e.target.value) updateActor(selectedIndex, applyPosePreset(actor, e.target.value));
              }}>
                <option value="">직접 편집</option>
                {POSE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
              </select>
            </label>
            {["fk","ik"].includes(mode) && <label>관절
              <select value={joint} onChange={(e) => setJoint(e.target.value)}>
                {keys.map((key) => <option key={key} value={key}>{JOINT_LABELS[key]}</option>)}
              </select>
            </label>}
          </div>
          {mode === "placement" && <div className="camera-controls">
            {(["좌우", "높이", "앞뒤"] as const).map((label, index) => <Slider key={label} label={`인물 ${label}`} min={-4} max={4} step={0.05} unit="m" value={actor.position[index]}
              change={(value) => { const position = [...actor.position] as Actor3D["position"]; position[index] = value; updateActor(selectedIndex, { ...actor, position }); }} />)}
          </div>}
          {mode === "heading" && <Slider label="인물 방향" min={-180} max={180} value={actor.yaw} change={(yaw) => updateActor(selectedIndex, { ...actor, yaw })} />}
          <div className="row">
            <button onClick={() => updateActor(selectedIndex, { ...applyPosePreset(actor, actor.presetId ?? "standing") })}>관절 원위치</button>
            {mode !== "camera" && <button onClick={() => toggleSlot(selected.id)}>이 인물 숨기기</button>}
          </div>
        </div>;
      })()}

      {geometry && <div className="form">
        <h3>자동 구도·자세</h3>
        {geometry.choices.filter((choice) => choice.options.length > 1).map((choice) => <label key={choice.axis}>
          {choice.axis === "direction" ? "방향 후보" : "상하 후보"}
          <select value={choice.selected.id} onChange={(e) => override({ picks: { ...overrides.picks, [choice.axis]: e.target.value } })}>
            {choice.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>)}
        <div className="auto-geometry-list">
          {geometry.terms.filter((value) => value.text).map((value) => <div className="row" key={value.id}>
            <span className="small">{value.character ? `캐릭터 ${value.character} · ` : ""}{value.label}</span>
            <button aria-label={`${value.label} 고정 전환`} aria-pressed={pins.some((item) => item.id === value.id)} onClick={() => pin(value)}>
              {pins.some((item) => item.id === value.id) ? "고정 해제" : "고정"}
            </button>
            <button aria-label={`${value.label} 제외`} onClick={() => remove(value)}>제외</button>
          </div>)}
        </div>
        {removed.length > 0 && <details><summary>제외된 판정 {removed.length}개</summary>
          {removed.map((id) => <div className="row small" key={id}>
            <span>{id.slice(id.indexOf(":") + 1)}</span>
            <button onClick={() => override({ removed: removed.filter((item) => item !== id) })}>복원</button>
          </div>)}
        </details>}
        {actors.map((actor) => {
          const frame = geometry.actors[actor.index];
          if (!frame) return null;
          return <p key={actor.id} className="small muted">
            캐릭터 {actor.index} · {frame.onScreen
              ? `프레임 안: ${BODY_REGIONS.filter((region) => frame.visible.includes(region) && region !== "wholeBody").map((region) => REGION_NAMES[BODY_REGIONS.indexOf(region)]).join(", ")}`
              : "프레임 밖"}
          </p>;
        })}
      </div>}
    </>}
  </div>;
}
