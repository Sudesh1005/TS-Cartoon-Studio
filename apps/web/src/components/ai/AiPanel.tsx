import { useMemo, useState } from "react";
import { useAi } from "../../store/ai";
import { useProject } from "../../store/project";
import { setBridge, setBridgePort } from "../../lib/commands/bridge";
import { describeCommand, executeCommands, isDestructive, validateCommands } from "../../lib/commands/execute";
import { buildPrompt, parseReply } from "../../lib/commands/prompt";

const field = "w-full bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent text-xs";
const btn = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs disabled:opacity-40";
const btnPrimary = "px-2 py-1 rounded bg-accent text-white text-xs hover:opacity-90 disabled:opacity-40";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      {children}
    </section>
  );
}

const STATUS_TEXT = { off: "Off", connecting: "Waiting for Claude Desktop bridge…", connected: "Connected" } as const;
const STATUS_DOT = { off: "bg-muted", connecting: "bg-yellow-500", connected: "bg-green-500" } as const;

function ClaudeDesktop() {
  const { bridgeOn, status, port, askAlways } = useAi();
  const set = useAi((s) => s.set);
  const [showSetup, setShowSetup] = useState(false);
  return (
    <Section title="A · Claude Desktop (uses your Claude plan)">
      <p className="text-muted leading-relaxed mb-2">
        Type your idea in Claude Desktop. Claude changes this project live: adds objects, sets the sky, keys the animation. You can always undo with Ctrl+Z.
      </p>
      <label className="flex items-center gap-2 mb-2">
        <input type="checkbox" checked={bridgeOn} onChange={(e) => setBridge(e.target.checked)} />
        <span>Let Claude Desktop connect to this app</span>
      </label>
      <div className="flex items-center gap-2 mb-2">
        <span className={`inline-block w-2 h-2 rounded-full ${STATUS_DOT[status]}`} />
        <span>{STATUS_TEXT[status]}</span>
      </div>
      <label className="flex items-center gap-2 mb-2">
        <input type="checkbox" checked={askAlways} onChange={(e) => { set({ askAlways: e.target.checked }); try { localStorage.setItem("cartoon.ai.askAlways", JSON.stringify(e.target.checked)); } catch { /* ignore */ } }} />
        <span>Ask me before every change (deleting always asks)</span>
      </label>
      <button className={btn} onClick={() => setShowSetup((v) => !v)}>{showSetup ? "Hide" : "Show"} one-time setup</button>
      {showSetup && (
        <div className="mt-2 space-y-2 leading-relaxed">
          <p>1. In a terminal, once: <code className="text-accent">npm run build -w apps/mcp</code></p>
          <p>2. Claude Desktop → Settings → Developer → Edit Config. Add this under <code>mcpServers</code>, then restart Claude Desktop:</p>
          <pre className="bg-bg border border-border rounded p-2 overflow-x-auto select-all text-xs">{`"cartoon-studio": {
  "command": "node",
  "args": ["<your folder>\\\\apps\\\\mcp\\\\dist\\\\server.cjs"]
}`}</pre>
          <p>3. Open a project here, switch the box above on, and ask Claude: <em>“Use TS Cartoon Studio: make a village scene with two kids and a tree.”</em></p>
          <label className="flex items-center gap-2">
            Port
            <input className={field + " !w-20"} type="number" value={port} min={1024} max={65535} onChange={(e) => setBridgePort(Number(e.target.value) || 7788)} />
          </label>
          <p className="text-muted">Only this app (localhost) can reach the bridge. Keep this tab open while Claude works.</p>
        </div>
      )}
    </Section>
  );
}

function CopyPaste() {
  const projectOpen = useProject((s) => !!s.project);
  const addLog = useAi((s) => s.addLog);
  const [request, setRequest] = useState("");
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const parsed = useMemo(() => {
    if (!reply.trim()) return null;
    const p = parseReply(reply);
    if (p.error) return { errors: [p.error], commands: [] };
    const v = validateCommands(p.commands);
    return { errors: v.errors, commands: v.commands };
  }, [reply]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildPrompt(request));
      setCopied("Prompt copied. Paste it into a Claude chat (claude.ai).");
    } catch {
      setCopied("The browser blocked copying. Allow clipboard access for this page and try again.");
    }
  };
  const run = () => {
    if (!parsed || parsed.errors.length || !parsed.commands.length) return;
    if (isDestructive(parsed.commands) && !window.confirm("This list DELETES objects. Run it anyway? (Ctrl+Z can undo it.)")) return;
    const r = executeCommands(parsed.commands);
    addLog("paste", r.ok, r.ok ? `Applied ${parsed.commands.length} command(s).` : r.error ?? "Failed");
    setDone(r.ok ? `Done: ${parsed.commands.length} command(s) applied as one undo step.` : `Nothing changed. ${r.error}`);
    if (r.ok) setReply("");
  };

  return (
    <Section title="B · Copy-paste (any chat, works with Claude Pro)">
      <p className="text-muted leading-relaxed mb-2">No setup. Copy a prompt, paste it into claude.ai, then paste Claude's answer back here.</p>
      <p className="mb-1">1. What do you want?</p>
      <textarea className={field + " h-20"} placeholder="e.g. A village street at sunset with three houses, a tree and a lamp. Camera slowly moves in." value={request} onChange={(e) => setRequest(e.target.value)} />
      <div className="flex items-center gap-2 my-2">
        <button className={btnPrimary} disabled={!projectOpen} onClick={() => void copy()}>Copy prompt for Claude</button>
        {copied && <span className="text-muted">{copied}</span>}
      </div>
      <p className="mb-1">2. Paste Claude's reply</p>
      <textarea className={field + " h-28 font-mono"} placeholder='{"commands":[ ... ]}' value={reply} onChange={(e) => { setReply(e.target.value); setDone(null); }} />
      {parsed && parsed.errors.length > 0 && (
        <ul className="mt-2 text-red-400 space-y-1">{parsed.errors.slice(0, 6).map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
      {parsed && parsed.errors.length === 0 && parsed.commands.length > 0 && (
        <div className="mt-2">
          <p className="text-muted mb-1">{parsed.commands.length} command(s) ready:</p>
          <ol className="list-decimal pl-5 max-h-40 overflow-y-auto space-y-0.5">
            {parsed.commands.map((c, i) => <li key={i} className={c.type === "remove_object" ? "text-red-400" : ""}>{describeCommand(c)}</li>)}
          </ol>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <button className={btnPrimary} disabled={!projectOpen || !parsed || parsed.errors.length > 0 || parsed.commands.length === 0} onClick={run}>Run commands</button>
        <button className={btn} onClick={() => useProject.getState().undo()}>Undo</button>
      </div>
      {done && <p className="mt-2">{done}</p>}
    </Section>
  );
}

function Activity() {
  const log = useAi((s) => s.log);
  if (!log.length) return null;
  return (
    <Section title="Activity">
      <ul className="space-y-1">
        {log.slice(0, 12).map((l) => (
          <li key={l.id} className={l.ok ? "" : "text-red-400"}>
            <span className="text-muted">{new Date(l.time).toLocaleTimeString()} · {l.source === "claude" ? "Claude" : "Paste"} · </span>{l.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export default function AiPanel() {
  return (
    <div className="h-full overflow-y-auto text-xs">
      <Section title="AI assistant (optional)">
        <p className="text-muted leading-relaxed">
          AI only sends commands to the editor. It cannot make models or voices, and the app works fully without it. Nothing leaves your PC in these two modes except what you paste into your own chat.
        </p>
      </Section>
      <ClaudeDesktop />
      <CopyPaste />
      <Activity />
    </div>
  );
}
