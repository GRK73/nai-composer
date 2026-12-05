import { useEffect, useRef, useState } from "react";
import { SceneViewport as View, type ViewProps } from "../../three/sceneViewport";

export default function SceneViewport(props: ViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<View | null>(null);
  const initial = useRef(props);
  const [noWebGl, setNoWebGl] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    try {
      const mounted = new View(container.current, initial.current);
      view.current = mounted;
      return () => { mounted.dispose(); view.current = null; };
    } catch (e) {
      setNoWebGl(true);
      initial.current.onError(`3D 화면을 열지 못했습니다: ${e}`);
    }
  }, []);
  useEffect(() => {
    if (view.current) view.current.setState(props);
  }, [props]);

  return <div className="scene-view" style={{ aspectRatio: props.aspect, width: `min(100%, ${Math.round(500 * props.aspect)}px)` }}
    aria-label="3D 카메라 프레임">
    <div ref={container} className="scene-view-canvas" />
    {!noWebGl && <span className="scene-frame" aria-hidden="true" />}
  </div>;
}
