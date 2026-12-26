# Making the final video

There are three ways to turn a project into an MP4. All three use the same scene code and the same export plan, so they give the same picture and sound.

| | Where it runs | Speed | Needs |
|---|---|---|---|
| **1. Export tab** (browser) | Your Chrome tab, your GPU | Fast. A 3 s 720p test took about 5 s. | Chrome/Edge with WebCodecs. Keep the tab in front. |
| **2. Command line** | Headless Chrome on your PC | Fast with your GPU, can run while you do other things | Node 20+, Chrome |
| **3. GitHub Actions** | GitHub's computers, CPU only | Slow (no GPU), but your PC stays free | A public repo |

## 1. Export tab (browser)

Export tab, then **Export MP4**. Choose whole video or only the open scene. Draft (720p 24 fps) is for checking; Final (1080p 30 fps) is for YouTube. 9:16 is for Shorts.

- Scene order and transitions (cut, or fade through black) are in the same panel.
- The MP4 is saved to the project's `Exports/` folder and also shown in a player.
- H.264 video + AAC audio. If your browser cannot encode AAC it uses Opus and tells you.
- **Keep the tab visible and the PC awake.** Chrome slows hidden tabs.
- The whole video is built in memory. One minute of 1080p is roughly 100 MB. If the tab crashes the render is lost, so for long videos render scene by scene ("Only this scene") and join the files in any video editor.

## 2. Command line

```bash
npm run build -w apps/web                       # once, and after updating the app
npm run render:project -- "D:/CartoonStudio/Projects/MyStory" --draft
npm run render:project -- "D:/CartoonStudio/Projects/MyStory" --out "D:/video.mp4"
```

Options: `--draft` (720p 24 fps), `--res 720p|1080p`, `--fps 24|30|60`, `--scenes id1,id2`, `--png` (lossless frames, slower), `--software` (force CPU rendering), `--chrome <path>`.

It starts the built app in headless Chrome, pulls every frame, and encodes with FFmpeg (H.264 CRF 18, limited-range BT.709, AAC). Headless Chrome may pick your integrated GPU instead of the NVIDIA one. To use the faster GPU: Windows Settings, System, Display, Graphics, add Chrome, Options, High performance.

## 3. GitHub Actions

1. Put the project folder in the repository under `projects/` (so `projects/MyStory/project.json` exists) and push. **The repository is public**: everything you commit is public. Only use assets you may share.
2. GitHub, Actions tab, **Render project**, Run workflow. Enter `projects/MyStory`, pick draft or final.
3. When it finishes, open the run and download `video` from Artifacts.

GitHub's runners have no GPU, so Chrome renders with SwiftShader (software WebGL). A simple scene runs at about 10 fps at 720p; heavy scenes with shadows and several characters will be slower. A job may run up to about 6 hours. Free minutes: public repositories have no minute limit on standard runners, but check GitHub's current terms.

This workflow has not been run on GitHub yet. The same command was run locally with `--software` (the same Chrome mode the runner uses) and produced a correct MP4.

## What the video contains

- Scenes in the order shown in the Export tab, each for its own length.
- Fade transitions dim the picture and the sound together (half out of one scene, half into the next).
- Audio is mixed from every scene's tracks (volume, mute/solo, fades). Audio that runs past the end of a scene is cut at the scene end.
