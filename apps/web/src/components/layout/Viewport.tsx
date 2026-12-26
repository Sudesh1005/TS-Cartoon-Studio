import { Magnet, Grid3x3, Maximize, Move3d, Rotate3d, Scale3d } from "lucide-react";
import { Canvas } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Grid, OrbitControls } from "@react-three/drei";
import { frameSize } from "@cartoon/schema";
import { useProject } from "../../store/project";
import { useEditor, type TransformMode } from "../../store/editor";
import { addModelToScene } from "../../lib/objects";
import { importModelsIntoProject } from "../../lib/projectIO";
import OutlineLayer from "../viewport/OutlineLayer";
import SceneObjects from "../viewport/SceneObjects";
import AnimationDriver from "../viewport/AnimationDriver";
import SceneEnvironment from "../viewport/SceneEnvironment";
import CaptionPreview from "../captions/CaptionPreview";
import GradePreview from "../captions/GradePreview";
import { CaptureHook, DevHook, FocusController, SceneCameraController } from "../viewport/ViewportHelpers";

const MODES: { id: TransformMode; label: string; key: string }[] = [
  { id: "translate", label: "Move", key: "W" },
  { id: "rotate", label: "Rotate", key: "E" },
  { id: "scale", label: "Scale", key: "R" },
];

/**
 * 3D viewport. `frameloop="demand"` means the GPU only draws when something
 * changes (camera moved, state changed) instead of 60 times a second, which
 * keeps the laptop cool while you are editing.
 */
export default function Viewport() {
  const settings = useProject((s) => s.project?.settings);
  const size = settings ? frameSize(settings.resolution, settings.aspect) : { width: 16, height: 9 };
  const ratio = size.width / size.height;
  const mode = useEditor((s) => s.mode);
  const setMode = useEditor((s) => s.setMode);
  const snap = useEditor((s) => s.snap);
  const showGrid = useEditor((s) => s.showGrid);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    const added = await importModelsIntoProject(files);
    added.forEach((m) => addModelToScene(m));
  };

  return (
    <div
      className="relative h-full w-full bg-[#2a2e37]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <Canvas
        shadows
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ position: [6, 5, 8], fov: 50, near: 0.1, far: 500 }}
        gl={{ antialias: true }}
        onPointerMissed={() => {
          // A click that ends a gizmo drag must not deselect the object.
          if (Date.now() - useEditor.getState().gizmoReleasedAt > 250) useEditor.getState().select(null);
        }}
      >
        <SceneEnvironment />

        {showGrid && (
        <Grid
          args={[40, 40]}
          cellSize={1}
          cellThickness={0.8}
          cellColor="#7d8aa3"
          sectionSize={5}
          sectionThickness={1.4}
          sectionColor="#b4c2dc"
          fadeDistance={45}
          infiniteGrid
        />
        )}

        <SceneObjects />
        <OutlineLayer />
        <AnimationDriver />
        <FocusController />
        <SceneCameraController />
        <DevHook />
        <CaptureHook />

        <OrbitControls makeDefault enableDamping={false} />
        <GizmoHelper alignment="top-right" margin={[64, 64]}>
          <GizmoViewport axisColors={["#ff5a5a", "#6bdc6b", "#4da3ff"]} labelColor="#111" />
        </GizmoHelper>
      </Canvas>

      {/* Output-frame guide: what will actually be rendered (16:9 or 9:16). */}
      <div className="pointer-events-none absolute inset-0 [container-type:size] grid place-items-center">
        <div
          className="relative border-2 border-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]"
          style={{ aspectRatio: String(ratio), width: `min(100cqw, 100cqh * ${ratio})` }}
        >
          <GradePreview />
          <CaptionPreview />
        </div>
      </div>

      <div className="absolute top-2 left-3 flex gap-1 rounded-lg bg-panel border-2 border-border p-1 shadow-lg">
        <button onClick={() => useEditor.getState().requestFocus()} title="Frame selected (F)" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] text-white hover:bg-panel-2"><Maximize size={15} />Frame <span className="opacity-70">F</span></button>
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            title={`${m.label} (${m.key})`}
            aria-pressed={mode === m.id}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] ${
              mode === m.id ? "bg-accent text-black font-semibold" : "text-white hover:bg-panel-2"
            }`}
          >
            {m.id === "translate" ? <Move3d size={15} /> : m.id === "rotate" ? <Rotate3d size={15} /> : <Scale3d size={15} />}{m.label} <span className="opacity-70">{m.key}</span>
          </button>
        ))}
      </div>

      <div className="absolute top-2 right-24 flex gap-1 rounded-lg bg-panel border-2 border-border p-1 shadow-lg">
        <button onClick={() => useEditor.getState().toggleSnap()} aria-pressed={snap} title="Snap moves to 0.5, rotation to 15°, scale to 0.1" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] ${snap ? "bg-accent text-black font-semibold" : "text-white hover:bg-panel-2"}`}><Magnet size={15} />Snap</button>
        <button onClick={() => useEditor.getState().toggleGrid()} aria-pressed={showGrid} title="Show/hide the editing grid (never rendered)" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[13px] text-white ${showGrid ? "bg-panel-2" : "hover:bg-panel-2 opacity-60"}`}><Grid3x3 size={15} />Grid</button>
      </div>

      <div className="pointer-events-none absolute bottom-2 left-3 right-3 w-fit max-w-[calc(100%-1.5rem)] truncate whitespace-nowrap rounded bg-black/60 px-2 py-1 text-xs text-white">
        Left-drag: orbit · Right-drag: pan · Wheel: zoom · Drop a .glb here to import · Frame: {size.width}×{size.height}
      </div>
    </div>
  );
}
