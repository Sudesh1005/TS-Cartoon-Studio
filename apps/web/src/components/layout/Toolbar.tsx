import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Captions, Check, ChevronDown, Clapperboard, Download, Ellipsis, Film, Mic, PanelBottom, PanelLeft, PanelRight, Redo2, Smile, Sparkles, Undo2, User,
  type LucideIcon,
} from "lucide-react";
import { useProject } from "../../store/project";
import { useUi, WORKSPACES } from "../../store/ui";
import { useWorkspace } from "../../store/workspace";
import { closeCurrentProject, exportZip } from "../../lib/projectIO";
import SaveControls, { useSaveAsDialog } from "./SaveControls";

const ICONS: Record<string, LucideIcon> = { scene: Clapperboard, character: User, animation: Film, voice: Mic, lipsync: Smile, captions: Captions, export: Download, ai: Sparkles };

/**
 * How much the toolbar is squeezed. The toolbar renders everything, measures, and goes one level up until it fits:
 *  0 everything            1 panel buttons: icons only         2 Undo/Redo icons only, Save As + Export ZIP in More
 *  3 tabs: icons only (active tab keeps its name), project name hidden
 *  4 panel buttons move to More, save status becomes a dot     5 tabs become one drop-down, short logo
 */
const MAX_LEVEL = 5;

const base = "inline-flex items-center gap-1.5 rounded-md border text-[13px] whitespace-nowrap shrink-0";
const flat = `${base} px-2.5 py-1.5 bg-panel-2 border-border text-white enabled:hover:border-accent disabled:opacity-40`;

/** A small pop-up menu. Rendered in a portal so the toolbar's overflow clipping cannot cut it off. */
function Menu({ label, icon, align = "right", children, buttonClass = flat }: {
  label: React.ReactNode;
  icon?: React.ReactNode;
  align?: "left" | "right";
  buttonClass?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const close = () => setPos(null);

  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("[data-menu-panel]") && !btnRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  const toggle = () => {
    if (pos) return close();
    const r = btnRef.current!.getBoundingClientRect();
    setPos(align === "right" ? { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) } : { top: r.bottom + 6, left: Math.max(8, r.left) });
  };

  return (
    <>
      <button ref={btnRef} className={buttonClass} onClick={toggle} aria-haspopup="menu" aria-expanded={!!pos}>
        {icon}
        {label}
      </button>
      {pos &&
        createPortal(
          <div
            data-menu-panel
            role="menu"
            className="fixed z-[60] min-w-52 max-w-[92vw] rounded-lg border-2 border-border bg-panel p-1 shadow-2xl"
            style={{ top: pos.top, left: pos.left, right: pos.right }}
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}

const itemCls = "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-white hover:bg-panel-2 disabled:opacity-40";

export default function Toolbar() {
  const project = useProject((s) => s.project);
  const ui = useUi();
  const busy = useWorkspace((s) => s.busy);
  const undo = useProject((s) => s.undo);
  const redo = useProject((s) => s.redo);
  const canUndo = useProject((s) => s.past.length > 0);
  const canRedo = useProject((s) => s.future.length > 0);
  const setSaveAs = useSaveAsDialog((s) => s.setOpen);

  const ref = useRef<HTMLElement>(null);
  const [level, setLevel] = useState(0);
  const [, setTick] = useState(0); // forces a re-render (and so a new fit check) even when level is already 0

  // Does it fit? If not, squeeze one more level (runs after every render, before the browser paints).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && level < MAX_LEVEL && el.scrollWidth > el.clientWidth + 1) setLevel((l) => l + 1);
  });
  // The window got a different width: start again from the roomiest layout.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        setLevel(0);
        setTick((t) => t + 1);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setLevel(0), [project?.name]);

  const iconOnlyToggles = level >= 1;
  const iconOnlyHistory = level >= 2;
  const iconOnlyTabs = level >= 3;
  const togglesInMore = level >= 4;
  const tabsDropdown = level >= 5;

  const active = WORKSPACES.find((w) => w.id === ui.workspace);
  const ActiveIcon = ICONS[ui.workspace];
  const panels = [
    { id: "left" as const, label: "Assets", on: ui.leftOpen, Icon: PanelLeft },
    { id: "right" as const, label: "Inspector", on: ui.rightOpen, Icon: PanelRight },
    { id: "timeline" as const, label: "Timeline", on: ui.timelineOpen, Icon: PanelBottom },
  ];
  const moreHasItems = level >= 2;

  return (
    <header ref={ref} className="h-14 shrink-0 flex flex-nowrap items-center gap-3 overflow-hidden px-3 bg-panel border-b-2 border-border">
      <button
        onClick={() => void closeCurrentProject()}
        title="Save and go back to the dashboard"
        className="shrink-0 whitespace-nowrap font-bold text-base text-accent hover:brightness-125"
      >
        {tabsDropdown ? "▶ TS" : "▶ TS Cartoon Studio"}
      </button>

      {!iconOnlyTabs && (
        <>
          <span className="text-muted shrink-0">/</span>
          <span className="truncate min-w-0 max-w-56" title={project?.name}>{project?.name}</span>
        </>
      )}

      {tabsDropdown ? (
        <Menu align="left" icon={ActiveIcon ? <ActiveIcon size={17} /> : null} label={<>{active?.label}<ChevronDown size={15} /></>} buttonClass={`${base} px-3 py-2 bg-accent border-accent text-black font-medium text-sm`}>
          {(close) =>
            WORKSPACES.map((w) => {
              const I = ICONS[w.id];
              return (
                <button key={w.id} role="menuitem" disabled={!w.ready} className={itemCls} onClick={() => { ui.setWorkspace(w.id); close(); }}>
                  {I && <I size={17} />}
                  <span className="flex-1">{w.label}</span>
                  {ui.workspace === w.id && <Check size={16} className="text-accent" />}
                </button>
              );
            })
          }
        </Menu>
      ) : (
        <nav className="flex shrink-0 items-center gap-1 ml-2" aria-label="Workspaces">
          {WORKSPACES.map((w) => {
            const I = ICONS[w.id];
            const isActive = ui.workspace === w.id && w.ready;
            const showLabel = !iconOnlyTabs || isActive;
            return (
              <button
                key={w.id}
                disabled={!w.ready}
                onClick={() => ui.setWorkspace(w.id)}
                title={w.ready ? w.label : `${w.label} — coming in Phase ${w.phase}`}
                aria-label={w.label}
                className={`${base} gap-2 py-2 text-sm font-medium ${iconOnlyTabs && !isActive ? "px-2.5" : "px-3.5"} ${
                  isActive ? "bg-accent border-accent text-black" : w.ready ? "bg-panel-2 border-border text-white hover:border-accent" : "border-transparent text-muted/60 cursor-not-allowed"
                }`}
              >
                {I && <I size={17} />}
                {/* Hidden labels stay in the page for screen readers. */}
                <span className={showLabel ? "" : "sr-only"}>{w.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <div className="flex shrink-0 items-center gap-1">
        <button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className={flat}>
          <Undo2 size={15} />
          <span className={iconOnlyHistory ? "sr-only" : ""}>Undo</span>
        </button>
        <button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" className={flat}>
          <Redo2 size={15} />
          <span className={iconOnlyHistory ? "sr-only" : ""}>Redo</span>
        </button>
      </div>

      <div className="ml-auto shrink-0"><SaveControls level={level} /></div>

      {!togglesInMore && (
        <div className="flex shrink-0 items-center gap-1">
          {panels.map(({ id, label, on, Icon }) => (
            <button
              key={id}
              onClick={() => ui.toggle(id)}
              aria-pressed={on}
              aria-label={label}
              title={`${on ? "Hide" : "Show"} ${label}`}
              className={`${base} px-2.5 py-1.5 ${on ? "bg-panel-2 border-border text-white" : "border-transparent text-muted hover:text-white hover:bg-panel-2"}`}
            >
              <Icon size={15} />
              <span className={iconOnlyToggles ? "sr-only" : ""}>{label}</span>
            </button>
          ))}
        </div>
      )}

      {moreHasItems && (
        <Menu label={<span className="sr-only">More</span>} icon={<Ellipsis size={18} />} buttonClass={`${flat} px-2.5`}>
          {(close) => (
            <>
              <div className="px-3 py-1 text-xs uppercase tracking-wider text-muted">Project</div>
              <button role="menuitem" disabled={!!busy} className={itemCls} onClick={() => { setSaveAs(true); close(); }}>Save a copy as…</button>
              <button role="menuitem" disabled={!!busy} className={itemCls} onClick={() => { void exportZip(); close(); }}>Export ZIP backup</button>
              {togglesInMore && (
                <>
                  <div className="my-1 border-t border-border" />
                  <div className="px-3 py-1 text-xs uppercase tracking-wider text-muted">Panels</div>
                  {panels.map(({ id, label, on, Icon }) => (
                    <button key={id} role="menuitemcheckbox" aria-checked={on} className={itemCls} onClick={() => ui.toggle(id)}>
                      <Icon size={16} />
                      <span className="flex-1">{label}</span>
                      {on && <Check size={16} className="text-accent" />}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </Menu>
      )}
    </header>
  );
}
