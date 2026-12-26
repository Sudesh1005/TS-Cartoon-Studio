import { useAi } from "../../store/ai";

/** Shown when Claude wants to delete something (or always, if the user chose so). Nothing runs until the user clicks. */
export default function ApprovalDialog() {
  const pending = useAi((s) => s.pending);
  if (!pending) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true">
      <div className="w-[420px] max-w-[92vw] rounded-lg border border-border bg-panel p-4 text-sm shadow-xl">
        <h2 className="mb-2 text-base font-semibold">{pending.title}</h2>
        <ul className="mb-3 max-h-56 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs">
          {pending.lines.map((l, i) => <li key={i} className={l.startsWith("DELETE") ? "text-red-400" : ""}>{l}</li>)}
        </ul>
        <p className="mb-3 text-xs text-muted">You can undo all of this with Ctrl+Z afterwards.</p>
        <div className="flex justify-end gap-2">
          <button className="rounded bg-panel-2 px-3 py-1 text-xs hover:bg-border" onClick={() => pending.resolve(false)}>Deny</button>
          <button className="rounded bg-accent px-3 py-1 text-xs text-white hover:opacity-90" onClick={() => pending.resolve(true)}>Allow</button>
        </div>
      </div>
    </div>
  );
}
