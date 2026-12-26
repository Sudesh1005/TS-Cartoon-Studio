import { create } from "zustand";
import { useSceneOverride } from "../lib/sceneContext";
import { keyIndexAt, upsertKey } from "../lib/animation/evaluate";
import {
  createEmptyProject,
  createScene,
  type AssetRef,
  type AudioClip,
  type AudioTrack,
  type Caption,
  type ClipInstance,
  type Ease,
  type Project,
  type ProjectSettings,
  type Scene,
  type SceneObject,
} from "@cartoon/schema";

/** Undo history stores objects + animation (not names/settings), per scene. */
type Editable = Pick<Scene, "objects" | "tracks" | "clips" | "audioTracks" | "audioClips" | "captions">;
type Snapshot = Record<string, Editable>;

const HISTORY_LIMIT = 100;
const COALESCE_MS = 800;

const snap = (p: Project): Snapshot =>
  Object.fromEntries(p.scenes.map((s) => [s.id, { objects: s.objects, tracks: s.tracks, clips: s.clips, audioTracks: s.audioTracks, audioClips: s.audioClips, captions: s.captions }]));

const restore = (p: Project, s: Snapshot): Project => ({
  ...p,
  scenes: p.scenes.map((sc) => (s[sc.id] ? { ...sc, ...s[sc.id] } : sc)),
});

const unchanged = (e: Editable | undefined, sc: Scene) =>
  !!e && e.objects === sc.objects && e.tracks === sc.tracks && e.clips === sc.clips && e.audioTracks === sc.audioTracks && e.audioClips === sc.audioClips && e.captions === sc.captions;

/** New track list with a key set at time t (creating the track if needed). */
function setKeyIn(
  tracks: Scene["tracks"],
  object: string,
  channel: string,
  t: number,
  v: number[],
  ease: Ease | undefined,
  eps: number,
  initial: number[] | undefined,
): Scene["tracks"] {
  const tr = tracks.find((x) => x.object === object && x.channel === channel);
  if (!tr) {
    const keys: Scene["tracks"][number]["keys"] = [];
    // Brand-new track at t > 0: also pin the starting value at 0 so the object doesn't jump.
    if (initial && t > eps) keys.push({ t: 0, v: initial, ease: "ease" });
    keys.push({ t, v, ease: ease ?? "ease" });
    return [...tracks, { id: crypto.randomUUID(), object, channel, keys }];
  }
  const existing = tr.keys[keyIndexAt(tr.keys, t, eps)];
  return tracks.map((x) =>
    x === tr ? { ...x, keys: upsertKey(x.keys, { t, v, ease: ease ?? existing?.ease ?? "ease" }, eps) } : x,
  );
}

const touch = (p: Project): Project => ({ ...p, updatedAt: new Date().toISOString() });

interface ProjectState {
  project: Project | null;
  activeSceneId: string | null;

  past: Snapshot[];
  future: Snapshot[];
  lastKey: string | null;
  lastTime: number;
  liveBase: Snapshot | null;

  createProject: (name: string, settings: ProjectSettings) => void;
  updateSettings: (patch: Partial<ProjectSettings>) => void;
  rename: (name: string) => void;
  closeProject: () => void;
  /** Replace the open project (from disk / ZIP). Clears undo history. */
  loadProject: (p: Project) => void;
  addAsset: (a: AssetRef) => void;
  removeAsset: (id: string) => void;

  addScene: () => void;
  selectScene: (id: string) => void;
  /** Name, duration, environment, lighting, camera. (Objects have their own undoable actions.) */
  updateScene: (id: string, patch: Partial<Omit<Scene, "id" | "objects">>) => void;
  duplicateScene: (id: string) => void;
  /** Move a scene one place earlier (-1) or later (+1) in the final video. */
  moveScene: (id: string, dir: -1 | 1) => void;
  removeScene: (id: string) => boolean;
  /** Add a complete scene (e.g. from the scene library). */
  addSceneFull: (scene: Scene) => void;

  addObject: (obj: SceneObject) => void;
  /** Several objects as ONE undo step (e.g. building a layout). */
  addObjects: (objs: SceneObject[]) => void;
  /* ---- animation (all undoable; `live` = no history, used while dragging) ---- */
  setKey: (
    object: string,
    channel: string,
    t: number,
    v: number[],
    o?: { ease?: Ease; key?: string; live?: boolean; initial?: number[] },
  ) => void;
  deleteKey: (trackId: string, index: number) => void;
  moveKey: (trackId: string, index: number, newT: number, o?: { live?: boolean; key?: string }) => void;
  setKeyEase: (trackId: string, index: number, ease: Ease) => void;
  deleteTrack: (trackId: string) => void;
  /** Replace all keys of a channel inside [from, to] by the given keys (one undo step). Creates the track if needed. */
  replaceKeys: (object: string, channel: string, from: number, to: number, keys: { t: number; v: number[]; ease?: Ease }[]) => void;
  /** Move every key of a track by dt seconds (never before 0). */
  shiftTrack: (trackId: string, dt: number) => void;
  addClip: (c: ClipInstance) => void;
  updateClip: (id: string, patch: Partial<Omit<ClipInstance, "id" | "object">>, o?: { live?: boolean; key?: string }) => void;
  removeClip: (id: string) => void;
  addAudioTrack: (t: AudioTrack) => void;
  updateAudioTrack: (id: string, patch: Partial<Omit<AudioTrack, "id">>, o?: { key?: string }) => void;
  removeAudioTrack: (id: string) => void;
  addAudioClips: (c: AudioClip[]) => void;
  updateAudioClip: (id: string, patch: Partial<Omit<AudioClip, "id">>, o?: { live?: boolean; key?: string }) => void;
  /** Replace some clips with others in one undo step (split, merge). */
  replaceAudioClips: (removeIds: string[], add: AudioClip[]) => void;
  removeAudioClips: (ids: string[]) => void;
  addCaptions: (c: Omit<Caption, "id">[]) => string[];
  updateCaption: (id: string, patch: Partial<Omit<Caption, "id">>, o?: { key?: string; live?: boolean }) => void;
  removeCaptions: (ids: string[]) => void;
  setCaptions: (c: Omit<Caption, "id">[]) => void;

  /** Remove every object from the active scene (undoable). */
  clearObjects: () => void;
  /** Undoable edit. Same `key` within 800ms collapses into one undo step. */
  updateObject: (id: string, patch: Partial<SceneObject>, key?: string) => void;
  removeObject: (id: string) => void;
  duplicateObject: (id: string) => string | null;

  /** Gizmo dragging: many live updates, one undo step. */
  beginLive: () => void;
  liveUpdate: (id: string, patch: Partial<SceneObject>) => void;
  endLive: () => void;

  undo: () => void;
  redo: () => void;
  /**
   * Run several edits as ONE undo step. If fn throws, everything it did is rolled back (including added scenes)
   * and the error is re-thrown. Used by the AI command runner.
   */
  runBatch: <T>(fn: () => T) => T;
}

export const useProject = create<ProjectState>((set, get) => {
  /** Apply fn to the active scene's objects, recording one history step. */
  const mutateScene = (fn: (e: Editable) => Partial<Editable>, key?: string, live = false) =>
    set((s) => {
      const { project, activeSceneId } = s;
      if (!project || !activeSceneId) return s;
      const now = Date.now();
      const coalesce = key !== undefined && key === s.lastKey && now - s.lastTime < COALESCE_MS;
      const next = (live ? (p: Project) => p : touch)({
        ...project,
        scenes: project.scenes.map((sc) =>
          sc.id === activeSceneId
            ? { ...sc, ...fn({ objects: sc.objects, tracks: sc.tracks, clips: sc.clips, audioTracks: sc.audioTracks, audioClips: sc.audioClips, captions: sc.captions }) }
            : sc,
        ),
      });
      if (live) return { project: next }; // beginLive() already saved the undo point
      return {
        project: next,
        past: coalesce ? s.past : [...s.past, snap(project)].slice(-HISTORY_LIMIT),
        future: [],
        lastKey: key ?? null,
        lastTime: now,
      };
    });

  /** Object-only edit (the common case). */
  const mutate = (fn: (objs: SceneObject[]) => SceneObject[], key?: string) =>
    mutateScene((e) => ({ objects: fn(e.objects) }), key);

  const eps = () => 0.5 / (get().project?.settings.fps ?? 30);

  return {
    project: null,
    activeSceneId: null,
    past: [],
    future: [],
    lastKey: null,
    lastTime: 0,
    liveBase: null,

    createProject: (name, settings) => {
      const p = createEmptyProject(name.trim() || "Untitled Project");
      p.settings = settings;
      set({ project: p, activeSceneId: p.scenes[0]?.id ?? null, past: [], future: [], liveBase: null });
    },

    updateSettings: (patch) =>
      set((s) =>
        s.project
          ? { project: touch({ ...s.project, settings: { ...s.project.settings, ...patch } }) }
          : s,
      ),

    rename: (name) =>
      set((s) =>
        s.project && name.trim() ? { project: touch({ ...s.project, name: name.trim() }) } : s,
      ),

    loadProject: (p) =>
      set({ project: p, activeSceneId: p.scenes[0]?.id ?? null, past: [], future: [], liveBase: null, lastKey: null }),

    addAsset: (a) =>
      set((s) => (s.project ? { project: touch({ ...s.project, assets: [...s.project.assets, a] }) } : s)),

    removeAsset: (id) =>
      set((s) =>
        s.project ? { project: touch({ ...s.project, assets: s.project.assets.filter((a) => a.id !== id) }) } : s,
      ),

    closeProject: () =>
      set({ project: null, activeSceneId: null, past: [], future: [], liveBase: null }),

    addScene: () =>
      set((s) => {
        if (!s.project) return s;
        const scene = createScene(`Scene ${s.project.scenes.length + 1}`);
        return {
          project: touch({ ...s.project, scenes: [...s.project.scenes, scene] }),
          activeSceneId: scene.id,
        };
      }),

    selectScene: (id) => set({ activeSceneId: id }),

    updateScene: (id, patch) =>
      set((s) =>
        s.project
          ? {
              project: touch({
                ...s.project,
                scenes: s.project.scenes.map((sc) => (sc.id === id ? { ...sc, ...patch } : sc)),
              }),
            }
          : s,
      ),

    addObject: (obj) => mutate((objs) => [...objs, obj]),

    setKey: (object, channel, t, v, o = {}) =>
      mutateScene(
        (e) => ({ tracks: setKeyIn(e.tracks, object, channel, Math.max(0, t), v, o.ease, eps(), o.initial) }),
        o.key,
        o.live,
      ),

    deleteKey: (trackId, index) =>
      mutateScene((e) => ({
        tracks: e.tracks
          .map((tr) => (tr.id === trackId ? { ...tr, keys: tr.keys.filter((_, i) => i !== index) } : tr))
          .filter((tr) => tr.keys.length > 0), // a track with no keys is removed
      })),

    moveKey: (trackId, index, newT, o = {}) =>
      mutateScene(
        (e) => ({
          tracks: e.tracks.map((tr) => {
            if (tr.id !== trackId || !tr.keys[index]) return tr;
            const t = Math.max(0, newT);
            if (tr.keys.some((k, i) => i !== index && Math.abs(k.t - t) <= eps())) return tr; // spot taken
            return { ...tr, keys: tr.keys.map((k, i) => (i === index ? { ...k, t } : k)).sort((a, b) => a.t - b.t) };
          }),
        }),
        o.key,
        o.live,
      ),

    setKeyEase: (trackId, index, ease) =>
      mutateScene((e) => ({
        tracks: e.tracks.map((tr) =>
          tr.id === trackId ? { ...tr, keys: tr.keys.map((k, i) => (i === index ? { ...k, ease } : k)) } : tr,
        ),
      })),

    deleteTrack: (trackId) => mutateScene((e) => ({ tracks: e.tracks.filter((t) => t.id !== trackId) })),
    replaceKeys: (object, channel, from, to, keys) =>
      mutateScene((e) => {
        const incoming = keys.map((k) => ({ t: Math.max(0, k.t), v: k.v, ease: k.ease ?? ("hold" as Ease) }));
        const tr = e.tracks.find((x) => x.object === object && x.channel === channel);
        if (!tr) return { tracks: [...e.tracks, { id: crypto.randomUUID(), object, channel, keys: incoming.sort((a, b) => a.t - b.t) }] };
        const kept = tr.keys.filter((k) => k.t < from - 1e-6 || k.t > to + 1e-6);
        const merged = [...kept, ...incoming].sort((a, b) => a.t - b.t);
        return { tracks: e.tracks.map((x) => (x.id === tr.id ? { ...x, keys: merged } : x)) };
      }),
    shiftTrack: (trackId, dt) =>
      mutateScene((e) => ({
        tracks: e.tracks.map((x) => (x.id === trackId ? { ...x, keys: x.keys.map((k) => ({ ...k, t: Math.max(0, k.t + dt) })) } : x)),
      })),

    addClip: (c) => mutateScene((e) => ({ clips: [...e.clips, c] })),

    updateClip: (id, patch, o = {}) =>
      mutateScene((e) => ({ clips: e.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), o.key, o.live),

    removeClip: (id) => mutateScene((e) => ({ clips: e.clips.filter((c) => c.id !== id) })),

    addAudioTrack: (t) => mutateScene((e) => ({ audioTracks: [...e.audioTracks, t] })),
    updateAudioTrack: (id, patch, o = {}) =>
      mutateScene((e) => ({ audioTracks: e.audioTracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }), o.key),
    removeAudioTrack: (id) =>
      mutateScene((e) => ({
        audioTracks: e.audioTracks.filter((t) => t.id !== id),
        audioClips: e.audioClips.filter((c) => c.track !== id),
      })),
    addAudioClips: (c) => mutateScene((e) => ({ audioClips: [...e.audioClips, ...c] })),
    updateAudioClip: (id, patch, o = {}) =>
      mutateScene((e) => ({ audioClips: e.audioClips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), o.key, o.live),
    replaceAudioClips: (removeIds, add) =>
      mutateScene((e) => ({ audioClips: [...e.audioClips.filter((c) => !removeIds.includes(c.id)), ...add] })),
    removeAudioClips: (ids) => mutateScene((e) => ({ audioClips: e.audioClips.filter((c) => !ids.includes(c.id)) })),
    addCaptions: (list) => {
      const made = list.map((c) => ({ ...c, id: crypto.randomUUID() }));
      mutateScene((e) => ({ captions: [...e.captions, ...made].sort((a, b) => a.start - b.start) }));
      return made.map((c) => c.id);
    },
    updateCaption: (id, patch, o = {}) => mutateScene((e) => ({ captions: e.captions.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), o.key, o.live),
    removeCaptions: (ids) => mutateScene((e) => ({ captions: e.captions.filter((c) => !ids.includes(c.id)) })),
    setCaptions: (list) => mutateScene(() => ({ captions: list.map((c) => ({ ...c, id: crypto.randomUUID() })).sort((a, b) => a.start - b.start) })),

    addObjects: (objs) => mutate((cur) => [...cur, ...objs]),

    clearObjects: () => mutate(() => []),

    duplicateScene: (id) =>
      set((s) => {
        const src = s.project?.scenes.find((sc) => sc.id === id);
        if (!s.project || !src) return s;
        const idMap = new Map(src.objects.map((o) => [o.id, crypto.randomUUID()]));
        const copy: Scene = structuredClone({
          ...src,
          id: crypto.randomUUID(),
          name: `${src.name} copy`,
          objects: src.objects.map((o) => ({ ...o, id: idMap.get(o.id)! })),
          tracks: src.tracks.map((t) => ({ ...t, id: crypto.randomUUID(), object: idMap.get(t.object) ?? t.object })),
          clips: src.clips.map((c) => ({ ...c, id: crypto.randomUUID(), object: idMap.get(c.object) ?? c.object })),
          ...(() => {
            const tMap = new Map(src.audioTracks.map((t) => [t.id, crypto.randomUUID()]));
            return {
              audioTracks: src.audioTracks.map((t) => ({ ...t, id: tMap.get(t.id)! })),
              audioClips: src.audioClips.map((c) => ({ ...c, id: crypto.randomUUID(), track: tMap.get(c.track) ?? c.track })),
              captions: src.captions.map((c) => ({ ...c, id: crypto.randomUUID() })),
            };
          })(),
        });
        return { project: touch({ ...s.project, scenes: [...s.project.scenes, copy] }), activeSceneId: copy.id };
      }),

    moveScene: (id, dir) =>
      set((s) => {
        if (!s.project) return s;
        const i = s.project.scenes.findIndex((x) => x.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= s.project.scenes.length) return s;
        const scenes = [...s.project.scenes];
        [scenes[i], scenes[j]] = [scenes[j]!, scenes[i]!];
        return { project: touch({ ...s.project, scenes }) };
      }),

    removeScene: (id) => {
      const { project, activeSceneId } = get();
      if (!project || project.scenes.length <= 1) return false; // a project always keeps one scene
      const scenes = project.scenes.filter((sc) => sc.id !== id);
      set({
        project: touch({ ...project, scenes }),
        activeSceneId: activeSceneId === id ? scenes[0]!.id : activeSceneId,
        past: [],
        future: [],
      });
      return true;
    },

    addSceneFull: (scene) =>
      set((s) => (s.project ? { project: touch({ ...s.project, scenes: [...s.project.scenes, scene] }), activeSceneId: scene.id } : s)),

    updateObject: (id, patch, key) =>
      mutate((objs) => objs.map((o) => (o.id === id ? { ...o, ...patch } : o)), key),

    removeObject: (id) =>
      mutateScene((e) => ({
        objects: e.objects.filter((o) => o.id !== id),
        tracks: e.tracks.filter((t) => t.object !== id),
        clips: e.clips.filter((c) => c.object !== id),
      })),

    duplicateObject: (id) => {
      const { project, activeSceneId } = get();
      const src = project?.scenes.find((sc) => sc.id === activeSceneId)?.objects.find((o) => o.id === id);
      if (!src) return null;
      const copy: SceneObject = {
        ...src,
        id: crypto.randomUUID(),
        name: `${src.name} copy`,
        position: [src.position[0] + 1, src.position[1], src.position[2] + 1],
      };
      mutateScene((e) => ({
        objects: [...e.objects, copy],
        tracks: [
          ...e.tracks,
          ...e.tracks
            .filter((t) => t.object === id)
            .map((t) => ({ ...structuredClone(t), id: crypto.randomUUID(), object: copy.id })),
        ],
        clips: [
          ...e.clips,
          ...e.clips.filter((c) => c.object === id).map((c) => ({ ...c, id: crypto.randomUUID(), object: copy.id })),
        ],
      }));
      return copy.id;
    },

    beginLive: () => {
      const { project } = get();
      if (project) set({ liveBase: snap(project) });
    },

    liveUpdate: (id, patch) =>
      set((s) => {
        const { project, activeSceneId } = s;
        if (!project || !activeSceneId) return s;
        return {
          project: {
            ...project,
            scenes: project.scenes.map((sc) =>
              sc.id === activeSceneId
                ? { ...sc, objects: sc.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }
                : sc,
            ),
          },
        };
      }),

    endLive: () =>
      set((s) => {
        if (!s.liveBase || !s.project) return { liveBase: null };
        const changed = s.project.scenes.some((sc) => !unchanged(s.liveBase![sc.id], sc));
        if (!changed) return { liveBase: null };
        return {
          project: touch(s.project),
          past: [...s.past, s.liveBase].slice(-HISTORY_LIMIT),
          future: [],
          liveBase: null,
          lastKey: null,
        };
      }),

    runBatch: (fn) => {
      const before = get();
      try {
        const out = fn();
        const after = get();
        if (after.project && before.project && after.project !== before.project) {
          // Scenes created inside the batch are not in the old snapshot: undo empties them instead of removing them.
          const made = after.project.scenes.filter((sc) => !before.project!.scenes.some((b) => b.id === sc.id));
          const empty: Editable = { objects: [], tracks: [], clips: [], audioTracks: [], audioClips: [], captions: [] };
          const base = { ...snap(before.project), ...Object.fromEntries(made.map((sc) => [sc.id, empty])) };
          set({ past: [...before.past, base].slice(-HISTORY_LIMIT), future: [], lastKey: null });
        }
        return out;
      } catch (e) {
        set({ project: before.project, activeSceneId: before.activeSceneId, past: before.past, future: before.future, lastKey: null });
        throw e;
      }
    },

    undo: () =>
      set((s) => {
        const prev = s.past[s.past.length - 1];
        if (!prev || !s.project) return s;
        return {
          project: touch(restore(s.project, prev)),
          past: s.past.slice(0, -1),
          future: [...s.future, snap(s.project)],
          lastKey: null,
        };
      }),

    redo: () =>
      set((s) => {
        const next = s.future[s.future.length - 1];
        if (!next || !s.project) return s;
        return {
          project: touch(restore(s.project, next)),
          future: s.future.slice(0, -1),
          past: [...s.past, snap(s.project)],
          lastKey: null,
        };
      }),
  };
});

export function useActiveScene(): Scene | null {
  const override = useSceneOverride();
  const active = useProject((s) => s.project?.scenes.find((sc) => sc.id === s.activeSceneId) ?? null);
  return override ?? active;
}

const NO_OBJECTS: SceneObject[] = [];
export function useObjects(): SceneObject[] {
  const override = useSceneOverride();
  const active = useProject((s) => s.project?.scenes.find((sc) => sc.id === s.activeSceneId)?.objects ?? NO_OBJECTS);
  return override ? override.objects : active;
}
