# Free hosting on Render

**Only the static site is needed.** The studio is a static web app: it runs in the visitor's browser and keeps projects on their own PC. The small API ([apps/server](../apps/server)) only offers a health check and the on/off status of a future AI proxy; the app does not call it today. Deploy it only if you want it.

Render's free web services have 512 MB RAM, sleep after inactivity and have a **temporary disk**. Nothing important is stored there, and heavy rendering is never done there.

## One-click: Blueprint

1. Push the repository to GitHub (public is fine, see the license warning in the README).
2. Render Dashboard, **New**, **Blueprint**, pick the repository. It reads [render.yaml](../render.yaml) and creates:
   - `cartoon-studio`: Static Site, build `npm run build -w apps/web`, publishes `apps/web/dist`, rewrites every path to `index.html` (deep links work), caches `/assets/*` for a year.
   - `cartoon-studio-api`: Free Web Service (Node), health check `/api/health`.
3. When asked, set `ALLOWED_ORIGINS` on the API to your site address, e.g. `https://cartoon-studio.onrender.com` (several: comma separated). Leave `ANTHROPIC_API_KEY` empty.
4. Open the static site URL in Chrome. Done.

Both build commands were tested from a clean checkout without the other workspaces installed (so ffmpeg and Chrome helper packages are not downloaded on Render).

## Manual setup (no Blueprint)

Static Site: build command `npm ci --workspace=apps/web --workspace=packages/schema --include-workspace-root && npm run build -w apps/web`, publish directory `apps/web/dist`, add a rewrite rule `/*` to `/index.html`.

Web Service: runtime Node, build `npm ci --workspace=apps/server --include-workspace-root && npm run build -w apps/server`, start `npm run start -w apps/server`, health check path `/api/health`.

## Environment variables (API)

| Variable | Meaning |
|---|---|
| `PORT` | Set by Render. Local default 8787. |
| `ALLOWED_ORIGINS` | Browser addresses allowed to call the API (CORS). Others get 403. |
| `AI_PROVIDER` | `none` (default). The studio's AI features (Claude Desktop, copy-paste) do not use the server at all. |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` | Only for a future in-app AI chat. Enter them in the Render dashboard, never in files or the repo. |

`.env.example` lists them for local use. `.env` is git-ignored.

## Limits of the hosted version

- Chrome / Edge only (folder access, WebCodecs). Other browsers show the dashboard but cannot save to a folder.
- Rendering uses the visitor's own GPU (Export tab), or GitHub Actions ([RENDERING.md](RENDERING.md)). Never Render's server.
- The Claude Desktop bridge talks to `localhost`. For the hosted site add its address to `CARTOON_ORIGINS` when starting `apps/mcp` ([AI.md](AI.md)). Microphone recording needs https, which Render provides.
- The free API sleeps after about 15 minutes idle and needs about a minute to wake. The studio itself does not depend on it.
- Check Render's current free-tier terms before relying on them; they change.

## Checks after deploying

```bash
curl https://<api>.onrender.com/api/health            # {"ok":true,...}
curl -H "Origin: https://evil.example" -i https://<api>.onrender.com/api/health   # 403
```
In the site: create a project, import a GLB, record 3 seconds, export a draft MP4.

## GitHub Pages (static editor, free)

The editor is a static site, so GitHub Pages can host it (public repository: free).

1. Repo Settings, Pages, Source = **GitHub Actions** (the workflow can also enable this).
2. Every push to `main` runs `.github/workflows/pages.yml`, which builds with `VITE_BASE=/<repo name>/` and publishes `apps/web/dist`.
3. Open `https://<user>.github.io/<repo name>/`.

Pages cannot set custom HTTP headers and cannot run Node. The editor needs neither. The optional API in `apps/server` is not part of the Pages deploy.
