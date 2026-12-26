/** Pull the command list out of a chat reply (code block or bare JSON, object or array). */
export function parseReply(text: string): { commands?: unknown[]; error?: string } {
  const candidates: string[] = [];
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  for (const m of text.matchAll(fence)) candidates.push(m[1]!.trim());
  candidates.push(text.trim());
  const firstBrace = text.search(/[\[{]/);
  if (firstBrace >= 0) candidates.push(text.slice(firstBrace).trim());
  for (const c of candidates) {
    for (const tryText of [c, c.slice(0, c.lastIndexOf("}") + 1), c.slice(0, c.lastIndexOf("]") + 1)]) {
      if (!tryText) continue;
      try {
        const j = JSON.parse(tryText) as unknown;
        if (Array.isArray(j)) return { commands: j };
        if (j && typeof j === "object" && Array.isArray((j as { commands?: unknown }).commands)) return { commands: (j as { commands: unknown[] }).commands };
      } catch {
        /* try the next candidate */
      }
    }
  }
  return { error: 'Could not find a JSON command list in that text. It should look like {"commands":[...]}.' };
}
