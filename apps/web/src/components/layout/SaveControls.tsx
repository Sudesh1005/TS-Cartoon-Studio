import { useEffect, useState } from "react";
import { create } from "zustand";
import { useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";
import { exportZip, saveAs, saveNow } from "../../lib/projectIO";

const btn = "px-2.5 py-1.5 rounded-md text-[13px] whitespace-nowrap bg-panel-2 text-white enabled:hover:border-accent enabled:hover:bg-accent/25 border border-border disabled:opacity-40";

/** The "Save a copy as…" dialog can be opened from the toolbar or from its More menu. */
export const useSaveAsDialog = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));

function Status({ dotOnly }: { dotOnly: boolean }) {
  const { save, saveError, lastSaved } = useWorkspace();
  const time = lastSaved ? new Date(lastSaved).toLocaleTimeString() : "";
  const map = {
    idle: { t: "", c: "text-muted", d: "bg-muted" },
    saved: { t: `Saved ${time}`, c: "text-green-400", d: "bg-green-400" },
    dirty: { t: "Unsaved changes…", c: "text-yellow-300", d: "bg-yellow-300" },
    saving: { t: "Saving…", c: "text-muted", d: "bg-muted" },
    error: { t: "Save failed", c: "text-red-400", d: "bg-red-400" },
  }[save];
  const title = saveError ?? (map.t || undefined);
  if (dotOnly) return <span role="status" title={title} aria-label={map.t || "No changes"} className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${map.d}`} />;
  // Fixed width so the toolbar does not jump around while the text changes.
  return (
    <span className={`block w-36 text-right text-xs whitespace-nowrap overflow-hidden text-ellipsis ${map.c}`} title={title} role="status">
      {map.t}
    </span>
  );
}

/** `level` is the toolbar's squeeze level: from 2 up, Save As / Export ZIP live in the More menu. */
export default function SaveControls({ level = 0 }: { level?: number }) {
  const projectName = useProject((s) => s.project?.name ?? "");
  const busy = useWorkspace((s) => s.busy);
  const { open: asking, setOpen: setAsking } = useSaveAsDialog();
  const [name, setName] = useState("");
  useEffect(() => {
    if (asking) setName(`${projectName} copy`);
  }, [asking, projectName]);

  return (
    <>
      <div className="flex items-center gap-2 shrink-0">
        <Status dotOnly={level >= 4} />
        <button className={btn} onClick={() => void saveNow()} title="Save (Ctrl+S)" disabled={!!busy}>Save</button>
        {level < 2 && (
          <>
            <button
              className={btn}
              disabled={!!busy}
              onClick={() => setAsking(true)}
            >
              Save As…
            </button>
            <button className={btn} onClick={() => void exportZip()} disabled={!!busy} title="Download the project as a ZIP backup">
              Export ZIP
            </button>
          </>
        )}
      </div>

      {asking && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={() => setAsking(false)}>
          <form
            className="w-96 max-w-[92vw] rounded border border-border bg-panel p-4 space-y-3"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              setAsking(false);
              void saveAs(name);
            }}
          >
            <h2 className="font-medium">Save a copy as…</h2>
            <input
              autoFocus
              className="w-full bg-bg border border-border rounded px-3 py-2 focus:outline-none focus:border-accent"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button type="button" className={btn} onClick={() => setAsking(false)}>Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-md text-[13px] bg-accent text-black font-medium">Save copy</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
