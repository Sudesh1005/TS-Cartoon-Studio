# Architecture

## Principles
1. **Everything runs on the user's PC.** Editing, audio, rendering use the user's GPU/CPU.
2. **No database.** A project is a normal folder with `project.json` + asset files.
3. **AI is optional.** The app must be fully usable with no API key.
4. **Render engine is independent of the UI.** `project.json` + assets -> frames -> MP4, as a pure function of time. The same engine runs in a browser tab, headless Chrome on the PC, or GitHub Actions.

## Layout
```
apps/web          React + TS + Vite + Tailwind + R3F   (the studio UI)
apps/server       Express (stateless): health, optional AI proxy
packages/schema   zod schema for project.json (shared by all)
tools/render-spike  headless-Chrome frame renderer + FFmpeg (becomes the render engine)
.github/workflows   render workflows (GitHub Actions, CPU software WebGL)
```

## Data flow
```
Browser (Chrome) --File System Access API--> user's project folder
      |                                       CartoonStudio/Projects/<name>/
      | (optional) /api/ai/*                    project.json, Characters/, Scenes/,
      v                                         Animations/, Audio/, Backgrounds/,
Express on Render (no files, no state)          Textures/, Exports/
```

## Rendering (three interchangeable backends, one engine)
| Backend | Where | Speed | Notes |
|---|---|---|---|
| Browser tab | user's PC, GPU | fast | WebCodecs MP4 (Phase 8) |
| Headless Chrome + FFmpeg | user's PC | fast, no tab needed | `tools/render-spike` |
| GitHub Actions | GitHub VM, CPU only | slow | public repo => assets public |

The picture must depend **only on time `t`** (see `window.renderFrame(t)` in the spike). No wall clock, no `requestAnimationFrame`.

## Storage rules
- Assets are referenced by relative path in `project.json`, never embedded.
- Large models/audio/video stay on the user's disk. Render's filesystem is temporary and is never used for projects.
- `schemaVersion` is stored in every project; bump it and add a migration when the shape changes.

## Security
- API keys only as server environment variables. Never in frontend code or in the repo (`.env` is git-ignored).
- CORS allow-list from `ALLOWED_ORIGINS`.
- All imported JSON is validated with the zod schema before use.

## Roadmap
| Phase | Scope | Status |
|---|---|---|
| 0 | Monorepo, schema, docs, render spike | done |
| 1 | Dark UI shell, dashboard, resizable panels, transport | done |
| 2 | Viewport: GLB import, select, move/rotate/scale, undo/redo | done |
| 9 (early) | Project folder save/open, autosave, ZIP (File System Access) | done |
| 3 | Character studio (check, faces, pose, looks, library) | done |
| 4 | Scene studio (environment, lighting, props, presets, scene library) | done |
| 5 | Timeline + keyframes | done |
| 6 | Voice studio | done |
| 7 | Manual lip sync | done |
| 8 | Export (browser MP4 + CLI + Actions workflow) | done |
| 10 | Optional AI assistant (JSON commands to the editor) | done (MCP + copy-paste) |
| 11 | Testing + Render deployment | done (docs, tests, blueprint; not yet deployed) |

## Project folders (Phase 9)
- The user picks one **workspace folder** (Chrome File System Access API). The handle is kept in IndexedDB; after a browser restart Chrome asks permission again (one click).
- Layout: `<workspace>/Projects/<name>/{project.json, project.json.bak, Characters/, Scenes/, Animations/, Audio/, Backgrounds/, Textures/, Exports/}`.
- Autosave 2.5 s after the last change; `Ctrl+S` saves now; previous `project.json` is kept as `.bak`.
- Imported models are copied into `Characters/` and referenced from `project.assets` by relative path.
- ZIP export skips `Exports/`; ZIP restore validates every path before writing (zip-slip safe). Limit ~1 GB (built in memory).
- Renaming a project does not rename its folder.

## Character studio (Phase 3)
- Each placed model gets its **own editable copy** (`lib/modelParts.ts`): own materials, shared textures. Edits never change the library copy or other placed copies.
- Edits are stored on the scene object as `character` (morphs, bone offsets from rest pose, material overrides, hidden meshes), keyed by stable part names, and saved in `project.json`.
- **Character Library** = `<workspace>/Library/Characters/<name>/{model.glb, character.json, textures/}`. Any project in the workspace can add it; files are copied into that project.
- Compatibility report (`lib/modelReport.ts`) is advisory: skeleton, built-in clips, expression morphs, mouth morphs / jaw bone (needed for Phase 7 lip sync).

## Scene studio (Phase 4)
- Each scene stores `environment` (sky gradient / color / picture, ground, fog), `lighting` (ambient, sun color/direction/height, shadows) and an optional `camera` used for rendering. Old project files without these fields still load (zod `prefault`).
- Built-in **procedural props** (tree, pine, bush, rock, house, building, road, lamp, bench, fence) are `kind: "prop"` objects: no files, tiny `project.json`, recolorable, toon shaded.
- **Presets** (Village, Forest, School, House, City, Garden, Street) = look + a generated layout. "Build layout" is one undo step.
- **Scene Library** = `<workspace>/Library/Scenes/<name>/{scene.json, assets/}`; placing it copies or reuses models and textures in the target project and remaps ids.
- Pictures: a 2:1 image becomes a 360 panorama, any other ratio a flat backdrop.

## Animation (Phase 5)

- **Data:** each scene has `tracks` (keyframes per object channel: position, rotation, scale, visible, morph:<name>, bone:<name>, cam.position/target/fov) and `clips` (imported GLB animation clips placed on the timeline with start, length, loop, speed).
- **Engine:** `lib/animation/evaluate.ts` is pure: `evaluateScene(scene, t)` returns the pose of every object at time t. It has no UI or three.js dependency, so the same code can drive the future renderer (browser tab, headless Chrome, GitHub Actions). Picture = f(t).
- **Interpolation:** linear, ease (cubic in-out), easeIn, easeOut, hold (step). A key's ease controls the segment from that key to the next. Values hold before the first and after the last key. Rotation is interpolated per Euler axis.
- **Clips:** the latest-started clip covering t wins. Hard cut between clips (no crossfade yet). Manual bone offsets are added on top of a clip.
- **Editing:** a property with keyframes is edited at the playhead as a keyframe; otherwise the static value changes, unless Auto-key is on. Diamonds (◇ none, ◆ key here, ◈ animated) sit next to Position/Rotation/Scale, expressions and bones.
- **Shortcuts:** Space play/pause, K key transform, Left/Right one frame, Home to start, Delete removes the selected keyframe or clip first.
- Playback runs from one clock (`lib/animation/clock.ts`) even when the timeline is hidden. Audio sync arrives with Phase 6.

## Voice studio (Phase 6)

- **Data:** each scene has `audioTracks` (voice / music / sfx, with volume, mute, solo) and `audioClips` (asset, start on the timeline, offset into the file, length, volume, fade in/out). Files live in `Audio/`; decoded buffers and waveform peaks are cached in memory (`lib/audio/buffers.ts`).
- **Recording:** raw PCM from an AudioWorklet (lossless, pausable), saved as WAV and placed at the playhead on a Voice track. Optional: play the animation while recording (headphones advised).
- **Editing:** move, trim by dragging clip edges, split (S), merge (bounce to a new WAV, so different files and gaps are fine), volume, fades, track mute/solo/volume. All of it is undoable.
- **Playback:** `lib/audio/mix.ts` schedules the clips on a Web Audio graph. While audio plays, the audio clock drives the playhead, so picture follows sound. The same scheduler runs offline for export, so the mix you hear is the mix you export (and what Phase 8 will put into the video).
- **Export:** WAV, MP3 (lamejs) and WebM/Opus (real time through MediaRecorder) into `Exports/`, plus a download.
- Audio is per project: a scene saved to the scene library does not carry its audio.

## Lip sync (Phase 7)

- **Data:** a track on the character with channel `viseme`; each key is [shape id, amount] with hold interpolation. Shapes: Rest, A, E, I, O, U, M/B/P, F/V (see `lib/lipsync/visemes.ts`, with Tamil letter hints). Moving from one shape to the next takes 60 ms and ends on the key, so keys land exactly where the sound is.
- **Rig (per character, saved with it):** `character.lipsync` picks how the shapes show up: blendshapes (viseme to morph map, auto-detected for Oculus/Ready Player Me, ARKit and generic names), a jaw bone (axis + angle), or a drawn mouth attached to a bone (works on any model, shapes are drawn with canvas). Models with no face rig still talk.
- **Workflow:** play the voice and tap the number keys (1-7, 0 = rest) in time, or click shapes at the playhead, or generate starter keys from the voice loudness (no AI; it does not recognise words). Keys are chips on the timeline: drag to retime, shift the whole track, edit shape/amount.
- Lip sync is part of the pure animation evaluation (`evaluateScene`), so the exported video gets the same mouth as the editor.

## Look: cartoon and realistic

- `scene.look.style` is `cartoon` (toon materials, ink line, no tone mapping) or `realistic` (PBR materials for the built-in props and ground, soft studio light from a built-in room environment, ACES filmic tone mapping, 4096 shadow map). Imported GLB models keep their own materials in both looks (toon only if you switch it on for that character).
- `scene.look.grade` (exposure, contrast, saturation, vignette) works in both looks. Exposure goes through the renderer, contrast and saturation through the same canvas filter in the preview and the export, the vignette is a radial gradient.
- `lib/lookPresets.ts` has the Cartoon and Realistic one-click presets (the realistic one also sets a low warm sun). Claude: `set_look {preset}`.
- Not built: bloom, depth of field, ambient occlusion, HDRI files (.hdr), 4K. They need a post-processing pipeline that works in the offline export and on GitHub CPU rendering.

## Subtitles (Phase 12)

- **Data:** `scene.captions` (id, start, end, text, in seconds from the scene start) and one look for the whole project, `settings.captions` (size and position as % of the frame height, colors, outline, background, bold). Old projects without them load with defaults.
- **Drawing:** one function, `drawCaption` in `lib/captions.ts`, is used by the editor preview (a canvas over the frame guide), the browser export and the headless/GitHub render. So the editor shows exactly what the video gets. Subtitles are drawn on the finished picture (before the fade to black), so they stay sharp and are not affected by the 3D post effects.
- **Font:** Noto Sans Tamil (OFL license) is bundled with the app (`@fontsource/noto-sans-tamil`), so Tamil letters join correctly on every PC and on GitHub Actions, with no font install.
- **UI:** Subtitles tab (script spread, add at playhead, .srt import, per line edit, look) and an amber lane in the timeline (drag to move, drag the ends to resize). Edits are undoable.
- **Claude commands:** `add_caption`, `clear_captions`, `set_caption_style`.

## Export (Phase 8)

How to use it: [RENDERING.md](RENDERING.md). Internals:

- **One plan, three backends.** `lib/render/plan.ts` (pure) turns the project into scenes, frame counts and transitions; `frameInfo(plan, frame)` gives scene + time + black level (fade through black). `lib/render/audio.ts` mixes all scene audio offline with the same scheduler as live playback.
- **Offscreen stage.** `components/export/RenderStage.tsx` draws a scene at time t on its own Canvas (`frameloop=never`), using its own registry and a scene override, so it never touches the editor viewport. `AnimationDriver` signals when a pose is applied before the frame is read.
- **Browser export.** `lib/render/exporter.ts`: WebCodecs H.264 + AAC (Opus fallback) into mp4-muxer, with back-pressure and cancel.
- **Headless.** `?render=1` loads `/__project.zip` and exposes `window.__render`; `tools/render-cli` pulls frames and audio and encodes with FFmpeg. `.github/workflows/render-project.yml` runs the same CLI with `--software` on a GitHub runner.

## AI assistant (Phase 10)

How to use it: [AI.md](AI.md). Internals:

- `packages/schema/src/commands.ts`: the command language (zod) and its text reference. One source for validation and for what the AI is told.
- `lib/commands/execute.ts`: validates, then applies commands through the normal store actions inside `runBatch` (one undo step, rollback on error). `describeStudio()` summarises the project for the AI.
- `lib/commands/bridge.ts`: WebSocket client to `apps/mcp`; handles state / run / screenshot; asks the user before deletes.
- `apps/mcp`: MCP stdio server + localhost WebSocket server (origin allow-list). It forwards requests only; it never edits the project itself.
- `lib/commands/prompt.ts` + `components/ai/AiPanel.tsx`: copy-paste mode.
