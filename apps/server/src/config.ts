/** All configuration comes from environment variables. Nothing is hardcoded. */
export const config = {
  port: Number(process.env.PORT ?? 8787),
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  ai: {
    provider: process.env.AI_PROVIDER ?? "none",
    anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
    geminiKey: process.env.GEMINI_API_KEY ?? "",
  },
} as const;

/** AI is enabled only if a provider AND its key are configured. */
export function aiEnabled(): boolean {
  const { provider, anthropicKey, geminiKey } = config.ai;
  if (provider === "anthropic") return anthropicKey.length > 0;
  if (provider === "gemini") return geminiKey.length > 0;
  return false;
}
