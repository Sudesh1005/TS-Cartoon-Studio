import { CommandSchema, MAX_COMMANDS, type Command } from "@cartoon/schema/commands";

/* Pure (no stores, no three.js) so it can be unit-tested in Node. */

/** One line per command for previews ("add tree 'Big Tree' at 2,0,3"). */
export function describeCommand(c: Command): string {
  switch (c.type) {
    case "add_primitive": return `Add ${c.kind}${c.name ? ` "${c.name}"` : ""}`;
    case "add_prop": return `Add ${c.kind}${c.name ? ` "${c.name}"` : ""}`;
    case "add_model": return `Add model "${c.asset}"${c.name ? ` as "${c.name}"` : ""}`;
    case "update_object": return `Change "${c.object}"`;
    case "remove_object": return `DELETE "${c.object}"`;
    case "apply_preset": return `Apply preset ${c.preset}${c.with_objects === false ? " (look only)" : " with objects"}`;
    case "set_environment": return "Change sky / ground / fog";
    case "set_lighting": return "Change lighting";
    case "set_look": return c.preset ? `Apply the ${c.preset} look` : "Change look (style, outline, color grade)";
    case "add_caption": return `Add subtitle "${c.text.length > 40 ? c.text.slice(0, 40) + "…" : c.text}"`;
    case "clear_captions": return "Remove all subtitles of this scene";
    case "set_caption_style": return "Change subtitle look";
    case "set_camera": return "Set scene camera";
    case "add_scene": return `Add scene${c.name ? ` "${c.name}"` : ""}`;
    case "select_scene": return `Open scene "${c.scene}"`;
    case "set_scene": return "Change scene name / length";
    case "set_keyframe": return `Key ${c.channel} of "${c.object}" at ${c.time}s`;
    case "set_expression": return `Key expression ${c.morph}=${c.value} of "${c.object}" at ${c.time}s`;
    case "set_camera_key": return `Key camera at ${c.time}s`;
    case "add_animation_clip": return `Play clip "${c.clip}" on "${c.object}" from ${c.start}s`;
    case "set_mouth": return `Mouth ${c.viseme} on "${c.object}" at ${c.time}s`;
  }
}

/** Validate without touching the project. Returns the typed commands or readable errors. */
export function validateCommands(raw: unknown): { commands: Command[]; errors: string[] } {
  if (!Array.isArray(raw)) return { commands: [], errors: ["Expected a list of commands."] };
  if (raw.length === 0) return { commands: [], errors: ["The list is empty."] };
  if (raw.length > MAX_COMMANDS) return { commands: [], errors: [`Too many commands (${raw.length}); the limit is ${MAX_COMMANDS}.`] };
  const commands: Command[] = [];
  const errors: string[] = [];
  raw.forEach((c, i) => {
    const r = CommandSchema.safeParse(c);
    if (r.success) commands.push(r.data);
    else {
      const t = typeof c === "object" && c && "type" in c ? String((c as { type: unknown }).type) : "?";
      errors.push(
        `#${i + 1} (${t}): ` +
          r.error.issues
            .slice(0, 3)
            .map((x) => `${x.path.join(".") || "command"}: ${x.message}`)
            .join("; "),
      );
    }
  });
  return { commands: errors.length ? [] : commands, errors };
}

/** Does the batch delete anything? (The UI asks the user first.) */
export const isDestructive = (cs: Command[]) => cs.some((c) => c.type === "remove_object");

