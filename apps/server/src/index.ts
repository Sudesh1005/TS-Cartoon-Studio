import express from "express";
import cors from "cors";
import { aiEnabled, config } from "./config.js";

const app = express();
app.disable("x-powered-by");
// Behind Render's proxy: needed for correct client info if rate limits are added later.
app.set("trust proxy", 1);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use(
  cors({
    origin(origin, cb) {
      // No Origin header = same-origin / curl / health checks.
      if (!origin || config.allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error(`Origin not allowed: ${origin}`));
    },
  }),
);
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "cartoon-studio-server", uptimeSeconds: Math.round(process.uptime()) });
});

// The frontend calls this to decide whether to show the AI panel.
// The app works fully when this returns enabled:false.
app.get("/api/ai/status", (_req, res) => {
  res.json({ enabled: aiEnabled(), provider: aiEnabled() ? config.ai.provider : "none" });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err.message.startsWith("Origin not allowed") ? 403 : 500).json({ error: err.message });
});

app.listen(config.port, () => {
  console.log(`Server listening on :${config.port} (AI ${aiEnabled() ? "on" : "off"})`);
});
