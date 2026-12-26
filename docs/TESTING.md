# Testing

| Command | What it checks | Time |
|---|---|---|
| `npm run typecheck` | TypeScript in every workspace | seconds |
| `npm test` | Unit tests of the pure logic: animation interpolation, lip-sync shapes, export plan, AI command validation, reply parsing, project-file schema (old files must still load) | seconds |
| `npm run test:e2e` | Real Chrome against the dev server: every phase 2-13 (import, characters, scenes, keyframes, recording with a fake mic, lip sync, MP4 export, project folders and ZIP, subtitles, realistic look, Claude bridge with a real MCP client and every Claude tool). `npm run test:e2e -- 5 8` runs only phases 5 and 8 | about 5 minutes |
| `npm run build && npm run test:prod` | The production build: loads without errors, no dev hooks, deep links work, browser features present, bundle size | seconds |

The browser tests need Chrome (`CHROME_PATH` if it is not in the default Windows folder) and `samples/RobotExpressive.glb` ([samples/README.md](../samples/README.md)). They use a private browser folder instead of the Windows folder picker, and a fake microphone.

CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) runs typecheck, unit tests and the production builds on every push.

## What is NOT covered by automatic tests

- The real Windows folder picker and Chrome's permission prompt after a restart.
- A real microphone and real Tamil speech.
- Lip sync on a character with real mouth morphs (a tiny test model stands in).
- Claude Desktop itself (a protocol-level client is used instead).
- Export on GitHub's runners (the same command is tested locally in software mode).
- Subtitles in the browser Export tab on your PC (the same drawing code is tested in the editor and in a real 9:16 CLI render with Tamil text; the hand check is a quick Export with your own script).
- Long videos (1 minute at 1080p) and low-end GPUs.

Test these by hand once on your PC; the list is the checklist.
