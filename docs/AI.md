# AI assistant (optional)

The studio works fully without any AI. The AI tab adds two ways to *describe* a scene in words. In both, the AI only sends **commands** (add a tree, key a position, set the sky). It cannot create models, voices or video, and it cannot do anything the editor UI cannot do. Every command is validated and if one command fails nothing changes. A batch of object and animation changes is one undo step (Ctrl+Z). Scene settings (sky, lighting, look, camera, subtitles style) are not part of undo, change them back by hand.

Command list: [packages/schema/src/commands.ts](../packages/schema/src/commands.ts) (the same text is given to the AI as its reference).

## A. Claude Desktop (uses your Claude plan, no API key)

```
Claude Desktop --stdio--> apps/mcp (this PC) --WebSocket 127.0.0.1--> TS Cartoon Studio tab in Chrome
```

One-time setup:

1. `npm run build:mcp` (creates `apps/mcp/dist/server.cjs`).
2. Claude Desktop, Settings, Developer, Edit Config. Add under `mcpServers`, then restart Claude Desktop:
   ```json
   "cartoon-studio": {
     "command": "node",
     "args": ["D:\\Sudesh\\Cartoon-Animation\\apps\\mcp\\dist\\server.cjs"]
   }
   ```
   (Claude Code: `claude mcp add cartoon-studio -- node <path>\apps\mcp\dist\server.cjs`.)
3. Open TS Cartoon Studio, open a project, AI tab, switch on **Let Claude Desktop connect to this app**. Status turns green.
4. In Claude Desktop: *"Use TS Cartoon Studio to build a village street with two houses, a tree and a lamp, then take a screenshot."*

Tools Claude gets:

| Tool | What it does |
|---|---|
| `get_command_reference` | Every editing command and its fields |
| `get_studio_state` | Scenes, objects, models (clips, bones, morphs, materials), audio and image files, captions, look |
| `run_commands` | A batch of editing commands. All or nothing: if one fails, the whole batch is rolled back |
| `take_screenshot` | A picture of the 3D viewport |
| `import_files` | Brings files from this PC into the open project: models (.glb .gltf .vrm), audio (.wav .mp3 .ogg .webm .m4a .aac .flac), images (.png .jpg .webp) |
| `project_action` | List, open, create and save projects in the workspace folder |
| `library_action` | List the character and scene library, save to it, add from it |
| `export_video` | Start a Draft (720p 24fps) or Final (1080p 30fps) MP4 export, check progress, cancel |

The editing commands cover everything on the Object, Character, Scene, Animation, Voice, Lip Sync and Subtitles tabs: add/duplicate/remove objects and scenes, reorder scenes, transitions, project format, sky/background, lighting, look (cartoon or realistic), camera, keyframes, clips, bone poses, materials and textures, lip-sync rig and keys (including generate from voice), audio tracks and clips, fit scene to audio, captions.

Safety:

- The bridge listens on `127.0.0.1` only and accepts only browser pages from `http://localhost:5173` (or 4173) and the author's GitHub Pages site `https://sudesh1005.github.io`. Add other addresses with `CARTOON_ORIGINS`. Change the port with `CARTOON_MCP_PORT` (and the same number in the AI tab).
- Deleting (objects, scenes, keyframes, clips, audio clips) always shows an Allow / Deny dialog in the app. "Ask me before every change" makes every batch, import, project, library and export action ask.
- `import_files` only reads files with the extensions above, at most 100 MB each, and only sends their bytes to the app. It never executes anything.
- No API key is involved; nothing is sent anywhere except what Claude Desktop itself sends to Anthropic in your chat.
- Keep the tab open while Claude works. Several bridge processes can run at once (Claude Desktop starts one per chat, Claude Code starts its own): the first owns the port, the others relay through it, and one of them takes over if the first exits.

## B. Copy-paste (any chat, works with Claude Pro on claude.ai)

AI tab, B: write what you want, **Copy prompt for Claude** (it contains the command list and the current project), paste into a chat, copy the reply, paste it into the box, check the preview, **Run commands**. Code block plus chatter around it is fine.

## Limits

- Only models already imported in the project can be added. Clips and morph names must exist on that model (the AI is told which).
- Lip-sync keys only move a mouth if the character has a lip-sync rig (Lip Sync tab).
- Ctrl+Z undoes object, keyframe, clip, audio and caption edits. Scene-level settings (lighting, look, sky, transitions, scene order, project format) are not undoable; Claude can set them back with another command.
- `.gltf` files that point to separate .bin/texture files cannot be imported; use .glb.
- Export needs the app tab in front and Chrome with WebCodecs. The MP4 is saved in the project Exports folder.
- After rebuilding the bridge (`npm run build:mcp`), quit Claude Desktop fully (File, Exit) and open it again.
- The Claude Desktop bridge is not available in the hosted (Render) version unless you add its address to `CARTOON_ORIGINS`.
- Not built: a chat panel inside the app that calls an LLM API with a key on the backend. The server already has the config hooks (`AI_PROVIDER`, keys as environment variables); say if you want it.
