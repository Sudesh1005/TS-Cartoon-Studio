# Your first video

Use Chrome. Everything stays on your PC.

1. **Start:** `npm run dev`, open http://localhost:5173.
2. **Folder:** click *Choose folder* and pick an empty folder, e.g. `D:\CartoonStudio`. Chrome asks for permission once; after a restart it asks again with one click. Projects are saved here as normal files (`Projects/<name>/project.json`, `Characters/`, `Audio/`, `Exports/`...).
3. **Project:** name it, choose 16:9 (YouTube) or 9:16 (Shorts), 720p to test.
4. **Character:** *Import GLB* (also `.gltf` and `.vrm`; free models: Quaternius, Kenney, Mixamo, VRoid; check each license, see [CHARACTERS.md](CHARACTERS.md)). The Character tab shows bones, expressions and whether it can lip-sync.
5. **Scene:** Scene tab, pick a preset (village, forest...), move things with W / E / R (move, rotate, scale). Save the camera with *Save current view*. The *Cartoon look* group turns the ink outline on or off and sets its color and width.
6. **Animate:** Animation tab. Move the playhead, move the object, press **K** (or turn on the ● Auto button). Add *Walking* clips from the model's own animations.
7. **Voice:** Voice tab, find your mic, record. Trim, split, fade. Add music and effects on other tracks.
8. **Lip sync:** Lip Sync tab, tap A / E / I / O / U / M while the audio plays, or *Generate from voice track* and fix the shapes.
9. **Subtitles:** Subtitles tab. Paste the Tamil script (one line per subtitle) and press *Spread over scene* (or *over voice-over*), then drag the amber bars on the timeline to match the voice. Or import an .srt file. White text with a black outline, lower-middle, is the default; size, position and colors are in the same tab. They are burned into the exported video.
10. **Export:** Export tab, *Draft* first, then *Final*. The MP4 lands in `Exports/`.
11. **Save:** automatic (2.5 s after a change). Ctrl+S saves now. *Export ZIP* makes a backup.

Shortcuts: Space play, Ctrl+Z / Ctrl+Y undo / redo, Ctrl+D duplicate, F frame selection, Delete remove.

Not working? Chrome must allow microphone for recording. For the video export keep the tab in front. See [RENDERING.md](RENDERING.md).
