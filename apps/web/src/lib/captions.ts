import type { Caption, CaptionStyle } from "@cartoon/schema";

/** Tamil-capable font bundled with the app (imported in main.tsx), so exports look the same on every PC and on GitHub. */
export const CAPTION_FONT = '"Noto Sans Tamil", "Nirmala UI", "Latha", sans-serif';
const SAMPLE = "தமிழ் Aa";

let fontReady: Promise<void> | null = null;
/** Resolves when the caption font files have loaded (call before drawing captions into a video). */
export function loadCaptionFont(): Promise<void> {
  if (!fontReady) {
    fontReady =
      typeof document === "undefined" || !document.fonts
        ? Promise.resolve()
        : Promise.all([document.fonts.load(`700 32px ${CAPTION_FONT}`, SAMPLE), document.fonts.load(`400 32px ${CAPTION_FONT}`, SAMPLE)])
            .then(() => undefined)
            .catch(() => undefined);
  }
  return fontReady;
}

/** The caption to show at time t (scene seconds). If lines overlap, the one that started last wins. */
export function activeCaption(captions: readonly Caption[] | undefined, t: number): Caption | undefined {
  let best: Caption | undefined;
  for (const c of captions ?? []) if (c.start <= t && t < c.end && (!best || c.start >= best.start)) best = c;
  return best;
}

interface Measure {
  measureText: (s: string) => { width: number };
}

/** Break text into lines no wider than maxWidth. Explicit line breaks are kept; words are never split. */
export function wrapLines(ctx: Measure, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let line = words[0]!;
    for (let i = 1; i < words.length; i++) {
      const next = `${line} ${words[i]}`;
      if (ctx.measureText(next).width <= maxWidth) line = next;
      else {
        out.push(line);
        line = words[i]!;
      }
    }
    out.push(line);
  }
  return out;
}

/** Draw one subtitle onto a canvas of size w x h. alpha lets it fade with the picture. */
export function drawCaption(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, style: CaptionStyle, alpha = 1): void {
  const px = Math.max(8, (style.size / 100) * h);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${style.bold ? 700 : 400} ${px}px ${CAPTION_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  const lines = wrapLines(ctx, text, w * 0.88);
  const lineH = px * 1.3;
  const total = lines.length * lineH;
  const cx = w / 2;
  const y0 = (style.position / 100) * h - total / 2 + lineH / 2;

  if (style.backgroundOpacity > 0 && lines.length) {
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = px * 0.6;
    const padY = px * 0.3;
    ctx.fillStyle = `rgba(0,0,0,${style.backgroundOpacity})`;
    const bx = cx - widest / 2 - padX;
    const by = y0 - lineH / 2 - padY;
    const bw = widest + padX * 2;
    const bh = total + padY * 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, px * 0.35);
    ctx.fill();
  }

  lines.forEach((line, i) => {
    const y = y0 + i * lineH;
    if (style.outlineWidth > 0) {
      ctx.strokeStyle = style.outlineColor;
      ctx.lineWidth = px * style.outlineWidth * 2; // the stroke is centered: half of it shows outside the letters
      ctx.strokeText(line, cx, y);
    }
    ctx.fillStyle = style.color;
    ctx.fillText(line, cx, y);
  });
  ctx.restore();
}

/* ---------- SRT import ---------- */

const TIME = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/;
const toSeconds = (m: RegExpMatchArray) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, "0")) / 1000;

/** Parse the text of an .srt file. Bad blocks are skipped. Times are seconds from the start of the file. */
export function parseSrt(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const blocks = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split("-->");
    const ma = a?.match(TIME);
    const mb = b?.match(TIME);
    const body = lines.slice(at + 1).join("\n").replace(/<[^>]+>/g, "").trim();
    if (!ma || !mb || !body) continue;
    const start = toSeconds(ma);
    const end = toSeconds(mb);
    if (end > start) out.push({ start, end, text: body });
  }
  return out;
}

/** Split a script (one subtitle per line) evenly across `duration` seconds, starting at `from`. */
export function spreadLines(script: string, from: number, duration: number): { start: number; end: number; text: string }[] {
  const lines = script.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || duration <= 0) return [];
  const each = duration / lines.length;
  return lines.map((text, i) => ({ start: from + i * each, end: from + (i + 1) * each, text }));
}
