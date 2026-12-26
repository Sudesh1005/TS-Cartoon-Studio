/** 83.5s @ 30fps -> "01:23:15" (mm:ss:frames) */
export function formatTimecode(seconds: number, fps: number): string {
  const total = Math.max(0, seconds);
  const mm = Math.floor(total / 60);
  const ss = Math.floor(total % 60);
  const ff = Math.floor((total % 1) * fps);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(mm)}:${p(ss)}:${p(ff)}`;
}
