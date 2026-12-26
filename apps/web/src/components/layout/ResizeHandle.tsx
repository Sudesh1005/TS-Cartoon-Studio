import { useRef } from "react";

interface Props {
  /** "x": drag left/right (vertical bar). "y": drag up/down (horizontal bar). */
  axis: "x" | "y";
  /** Current size of the panel being resized. */
  size: number;
  onResize: (next: number) => void;
  /** +1 if dragging towards the positive axis grows the panel, -1 if it shrinks it. */
  direction: 1 | -1;
}

export default function ResizeHandle({ axis, size, onResize, direction }: Props) {
  const start = useRef<{ pos: number; size: number } | null>(null);

  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pos: axis === "x" ? e.clientX : e.clientY, size };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const pos = axis === "x" ? e.clientX : e.clientY;
        onResize(start.current.size + (pos - start.current.pos) * direction);
      }}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      className={
        axis === "x"
          ? "w-1 shrink-0 cursor-col-resize bg-border hover:bg-accent/60 transition-colors"
          : "h-1 shrink-0 cursor-row-resize bg-border hover:bg-accent/60 transition-colors"
      }
    />
  );
}
