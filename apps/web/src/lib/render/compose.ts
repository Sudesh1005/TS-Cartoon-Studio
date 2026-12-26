/** Draw a rendered picture into the output canvas, darkened for fade transitions (0 = normal, 1 = black). */
export function compose(out: HTMLCanvasElement, picture: HTMLCanvasElement, black: number): void {
  const g = out.getContext("2d", { alpha: false })!;
  g.drawImage(picture, 0, 0, out.width, out.height);
  if (black > 0) {
    g.fillStyle = `rgba(0,0,0,${black})`;
    g.fillRect(0, 0, out.width, out.height);
  }
}
