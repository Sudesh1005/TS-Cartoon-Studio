import { useEffect } from "react";
import { useUi } from "../../store/ui";
import { usePlayback } from "../../store/playback";
import { useProject } from "../../store/project";
import { useEditor } from "../../store/editor";
import { deleteSelected, duplicateSelected } from "../../lib/objects";
import { saveNow } from "../../lib/projectIO";
import { useWorkspace } from "../../store/workspace";
import Toolbar from "./Toolbar";
import AiPanel from "../ai/AiPanel";
import ApprovalDialog from "../ai/ApprovalDialog";
import LeftPanel from "./LeftPanel";
import Inspector from "./Inspector";
import CharacterPanel from "../character/CharacterPanel";
import VoicePanel from "../audio/VoicePanel";
import ExportPanel from "../export/ExportPanel";
import CaptionsPanel from "../captions/CaptionsPanel";
import StageHost from "../export/StageHost";
import LipSyncPanel, { VISEME_HOTKEYS } from "../lipsync/LipSyncPanel";
import { addVisemeKey } from "../../lib/lipsync/edit";
import { splitClip } from "../../lib/audio/edit";
import Viewport from "./Viewport";
import Timeline from "./Timeline";
import { usePlaybackClock } from "../../lib/animation/clock";
import { keyTransform } from "../../lib/animation/edit";
import { evaluateScene } from "../../lib/animation/evaluate";
import ResizeHandle from "./ResizeHandle";

export default function StudioLayout() {
  const ui = useUi();
  const { notice, error, busy } = useWorkspace();
  usePlaybackClock();

  // Small windows: give the 3D view room by closing the side panels as the window shrinks (the toolbar can reopen them).
  useEffect(() => {
    let prev = window.innerWidth;
    const squeeze = (w: number, from: number) => {
      if (w < 1000 && from >= 1000) useUi.setState({ rightOpen: false });
      if (w < 760 && from >= 760) useUi.setState({ leftOpen: false });
    };
    squeeze(prev, 99999);
    const onResize = () => {
      squeeze(window.innerWidth, prev);
      prev = window.innerWidth;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Keyboard shortcuts (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow();
        return;
      }
      if (/INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const project = useProject.getState();
      const editor = useEditor.getState();

      if (e.code === "Space" && t.tagName !== "BUTTON") {
        e.preventDefault();
        const { playing, play, pause } = usePlayback.getState();
        playing ? pause() : play();
      } else if (ctrl && k === "z") {
        e.preventDefault();
        e.shiftKey ? project.redo() : project.undo();
      } else if (ctrl && k === "y") {
        e.preventDefault();
        project.redo();
      } else if (ctrl && k === "d") {
        e.preventDefault();
        duplicateSelected();
      } else if (!ctrl && (k === "delete" || k === "backspace")) {
        // A selected audio clip, keyframe or animation clip goes first; only then the object.
        const sc = project.project?.scenes.find((s) => s.id === project.activeSceneId);
        const sk = editor.selectedKey;
        const tr = sk && sc?.tracks.find((t) => t.id === sk.trackId);
        const i = tr && sk ? tr.keys.findIndex((x) => Math.abs(x.t - sk.t) < 1e-6) : -1;
        if (editor.selectedAudio.length) {
          project.removeAudioClips(editor.selectedAudio);
          editor.selectAudio(null);
        } else if (tr && i >= 0) {
          project.deleteKey(tr.id, i);
          editor.selectKey(null);
        } else if (editor.selectedClipId && sc?.clips.some((c) => c.id === editor.selectedClipId)) {
          project.removeClip(editor.selectedClipId);
          editor.selectClip(null);
        } else deleteSelected();
      } else if (!ctrl && useUi.getState().workspace === "lipsync" && k in VISEME_HOTKEYS && editor.selectedId) {
        // Tap a mouth shape at the playhead (also while the voice is playing).
        const o = project.project?.scenes.find((x) => x.id === project.activeSceneId)?.objects.find((x) => x.id === editor.selectedId);
        if (o?.kind === "model") addVisemeKey(o.id, VISEME_HOTKEYS[k]!);
      } else if (!ctrl && k === "s") {
        // Split the selected audio clip (or the one under the playhead) at the playhead.
        const sc = project.project?.scenes.find((x) => x.id === project.activeSceneId);
        const t0 = usePlayback.getState().time;
        const hit = sc?.audioClips.find((c) => editor.selectedAudio.includes(c.id)) ?? sc?.audioClips.find((c) => t0 > c.start && t0 < c.start + c.length);
        if (hit) splitClip(hit.id, t0, 1 / (project.project?.settings.fps ?? 30));
      } else if (!ctrl && k === "k") {
        const sc = project.project?.scenes.find((s) => s.id === project.activeSceneId);
        const o = sc?.objects.find((x) => x.id === editor.selectedId);
        if (sc && o) {
          const pb = usePlayback.getState();
          const p = evaluateScene(sc, pb.time, () => 0).objects.get(o.id);
          keyTransform(o.id, { position: p?.position ?? o.position, rotation: p?.rotation ?? o.rotation, scale: p?.scale ?? o.scale });
        }
      } else if (!ctrl && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const fps = project.project?.settings.fps ?? 30;
        const pb = usePlayback.getState();
        pb.pause();
        pb.seek(Math.round(pb.time * fps + (e.key === "ArrowLeft" ? -1 : 1)) / fps);
      } else if (!ctrl && e.key === "Home") {
        usePlayback.getState().seek(0);
      } else if (!ctrl && k === "w") editor.setMode("translate");
      else if (!ctrl && k === "e") editor.setMode("rotate");
      else if (!ctrl && k === "r") editor.setMode("scale");
      else if (!ctrl && k === "f") editor.requestFocus();
      else if (k === "escape") editor.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="h-full flex flex-col">
      <StageHost />
      <ApprovalDialog />
      <Toolbar />

      <div className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 flex">
          {ui.leftOpen && (
            <>
              <div style={{ width: ui.leftWidth }} className="shrink-0 min-h-0">
                <LeftPanel />
              </div>
              <ResizeHandle axis="x" size={ui.leftWidth} onResize={ui.setLeftWidth} direction={1} />
            </>
          )}

          <main className="flex-1 min-w-0">
            <Viewport />
          </main>

          {ui.rightOpen && (
            <>
              <ResizeHandle axis="x" size={ui.rightWidth} onResize={ui.setRightWidth} direction={-1} />
              <div style={{ width: ui.rightWidth }} className="shrink-0 min-h-0">
                {ui.workspace === "character" ? <CharacterPanel /> : ui.workspace === "voice" ? <VoicePanel /> : ui.workspace === "lipsync" ? <LipSyncPanel /> : ui.workspace === "captions" ? <CaptionsPanel /> : ui.workspace === "export" ? <ExportPanel /> : ui.workspace === "ai" ? <AiPanel /> : <Inspector />}
              </div>
            </>
          )}
        </div>

        {ui.timelineOpen && (
          <>
            <ResizeHandle axis="y" size={ui.timelineHeight} onResize={ui.setTimelineHeight} direction={-1} />
            <div style={{ height: ui.timelineHeight }} className="shrink-0">
              <Timeline />
            </div>
          </>
        )}
      </div>
      {(notice || error || busy) && (
        <div className="fixed bottom-3 right-3 z-40 max-w-md rounded border border-border bg-panel-2 px-3 py-2 shadow-lg text-xs whitespace-pre-wrap" role={error ? "alert" : "status"}>
          {busy ?? error ?? notice}
          {!busy && (
            <button className="ml-2 underline" onClick={() => useWorkspace.getState().patch({ error: null, notice: null })}>dismiss</button>
          )}
        </div>
      )}
    </div>
  );
}
