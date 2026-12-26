import { gradeFilter } from "../../lib/lookPresets";
import { useActiveScene } from "../../store/project";

/** Shows the scene's color grade and vignette inside the output frame, so the editor matches the exported video. */
export default function GradePreview() {
  const g = useActiveScene()?.look.grade;
  if (!g) return null;
  const f = gradeFilter(g);
  if (!f && g.vignette === 0) return null;
  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{
        backdropFilter: f ?? undefined,
        backgroundImage: g.vignette > 0 ? `radial-gradient(circle farthest-corner at center, rgba(0,0,0,0) 55%, rgba(0,0,0,${g.vignette * 0.75}) 100%)` : undefined,
      }}
      aria-hidden
    />
  );
}
