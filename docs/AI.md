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

Tools Claude gets: `get_command_reference`, `get_studio_state`, `run_commands`, `take_screenshot`.

Safety:

- The bridge listens on `127.0.0.1` only and accepts only browser pages from `http://localhost:5173` (or 4173) and the author's GitHub Pages site `https://sudesh1005.github.io`. Add other addresses with `CARTOON_ORIGINS`. Change the port with `CARTOON_MCP_PORT` (and the same number in the AI tab).
- Deleting objects always shows an Allow / Deny dialog. "Ask me before every change" makes every batch ask.
- No API key is involved; nothing is sent anywhere except what Claude Desktop itself sends to Anthropic in your chat.
- Keep the tab open while Claude works. Several bridge processes can run at once (Claude Desktop starts one per chat, Claude Code starts its own): the first owns the port, the others relay through it, and one of them takes over if the first exits.

## B. Copy-paste (any chat, works with Claude Pro on claude.ai)

AI tab, B: write what you want, **Copy prompt for Claude** (it contains the command list and the current project), paste into a chat, copy the reply, paste it into the box, check the preview, **Run commands**. Code block plus chatter around it is fine.

## Limits

- Only models already imported in the project can be added. Clips and morph names must exist on that model (the AI is told which).
- Lip-sync keys only move a mouth if the character has a lip-sync rig (Lip Sync tab).
- Undo of a batch that added a scene empties that scene; remove it from the scene list if you do not want it.
- The Claude Desktop bridge is not available in the hosted (Render) version unless you add its address to `CARTOON_ORIGINS`.
- Not built: a chat panel inside the app that calls an LLM API with a key on the backend. The server already has the config hooks (`AI_PROVIDER`, keys as environment variables); say if you want it.
