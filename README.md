# TS Cartoon Studio

Free, browser-based 3D cartoon animation studio (React + Three.js). Projects and media stay on your own
computer. No database, no paid service, no mandatory AI.

**What you can do:** import GLB characters, build scenes (village, forest, school...), animate with keyframes and
model clips, record and edit Tamil voice-over, lip sync by hand, and export an MP4 (720p / 1080p, 16:9 or 9:16).
Optionally describe a scene to Claude and let it set things up for you.

| Doc | What it is |
|---|---|
| [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) | First video, step by step |
| [docs/CHARACTERS.md](docs/CHARACTERS.md) | Where to get characters, and what each feature needs from a model |
| [docs/RENDERING.md](docs/RENDERING.md) | Export: browser, command line, GitHub Actions |
| [docs/AI.md](docs/AI.md) | Optional AI: Claude Desktop (MCP) or copy-paste |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Free hosting on Render |
| [docs/TESTING.md](docs/TESTING.md) | Running the tests |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built |

## Run locally
Requires Node 20+ and Chrome.

```bash
npm install
npm run dev          # web on http://localhost:5173, API on :8787
npm run typecheck
npm test             # unit tests (fast)
npm run build
```

## Render spike (headless Chrome -> MP4)
```bash
npm run spike                  # uses your GPU
FORCE_CPU=1 npm run spike      # software WebGL, like GitHub Actions
```
Output: `tools/render-spike/out/spike.mp4`.

## Licenses of assets
Only use CC0 / CC-BY (or your own) models, audio and music. This repo is public.
Never commit `.env` or API keys.
