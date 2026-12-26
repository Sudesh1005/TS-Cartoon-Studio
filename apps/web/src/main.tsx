import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
// Tamil-capable font for subtitles (SIL Open Font License), bundled so exports look the same everywhere.
import "@fontsource/noto-sans-tamil/400.css";
import "@fontsource/noto-sans-tamil/700.css";
import App from "./App";
import HeadlessRender from "./components/export/HeadlessRender";
import { devSetWorkspace, initWorkspace, startAutosave } from "./lib/projectIO";
import { useProject } from "./store/project";
import { useExportJob } from "./store/exportJob";
import { initBridge } from "./lib/commands/bridge";
import { useAi } from "./store/ai";

// Render mode (?render=1) is for scripts: it must not open or touch the workspace folder.
const renderMode = new URLSearchParams(location.search).has("render");
if (!renderMode) {
  startAutosave();
  void initWorkspace();
  initBridge();
}

// Dev-only hook so automated tests can use an in-browser folder instead of the OS picker.
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__cartoon = { devSetWorkspace, stores: { project: useProject, job: useExportJob, ai: useAi } };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {new URLSearchParams(location.search).has("render") ? <HeadlessRender /> : <App />}
  </StrictMode>,
);
