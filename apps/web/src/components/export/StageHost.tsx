import { useCallback } from "react";
import { useExportJob } from "../../store/exportJob";
import RenderStage, { type StageApi } from "./RenderStage";

/** Mounts the invisible render stage only while an export is running. */
export default function StageHost() {
  const size = useExportJob((s) => s.stageSize);
  const onReady = useCallback((api: StageApi | null) => useExportJob.getState().patch({ stage: api }), []);
  if (!size) return null;
  return <RenderStage width={size.width} height={size.height} onReady={onReady} />;
}
