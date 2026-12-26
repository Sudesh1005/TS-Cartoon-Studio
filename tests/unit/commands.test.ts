import { CommandSchema, COMMAND_REFERENCE, MAX_COMMANDS } from "../../packages/schema/src/commands.ts";
import { createEmptyProject, parseProject } from "../../packages/schema/src/index.ts";
import { validateCommands, isDestructive, describeCommand } from "../../apps/web/src/lib/commands/validate.ts";
import { parseReply } from "../../apps/web/src/lib/commands/parse.ts";

let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (!cond) fail++;
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra);
};

// every command in the schema is described in the text given to the AI
const types = CommandSchema.options.map((o) => o.shape.type.value as string);
ok("schema has the commands", types.length >= 17, String(types.length));
for (const t of types) ok(`reference mentions ${t}`, COMMAND_REFERENCE.includes(t));

// validation
const good = validateCommands([
  { type: "add_prop", kind: "tree", name: "T", position: [1, 0, 2] },
  { type: "set_keyframe", object: "T", channel: "position", time: 1, value: [0, 0, 0], ease: "linear" },
]);
ok("valid batch accepted", good.errors.length === 0 && good.commands.length === 2);
ok("unknown type rejected", validateCommands([{ type: "format_disk" }]).errors.length === 1);
ok("unknown kind rejected", validateCommands([{ type: "add_prop", kind: "dragon" }]).errors[0]!.includes("#1"));
ok("bad color rejected", validateCommands([{ type: "add_primitive", kind: "box", color: "red" }]).errors.length === 1);
ok("NaN/Infinity position rejected", validateCommands([{ type: "add_primitive", kind: "box", position: [1, 2, Infinity] }]).errors.length === 1);
ok("negative time rejected", validateCommands([{ type: "set_keyframe", object: "a", channel: "position", time: -1, value: [0, 0, 0] }]).errors.length === 1);
ok("too many rejected", validateCommands(Array.from({ length: MAX_COMMANDS + 1 }, () => ({ type: "remove_object", object: "a" }))).errors.length === 1);
ok("not an array rejected", validateCommands({ type: "add_prop" }).errors.length === 1);
ok("empty rejected", validateCommands([]).errors.length === 1);
ok("one bad command rejects the whole batch", validateCommands([{ type: "add_prop", kind: "tree" }, { nope: 1 }]).commands.length === 0);
ok("extra keys do not crash", validateCommands([{ type: "add_prop", kind: "tree", evil: "<script>" }]).errors.length === 0);
ok("__proto__ key is harmless", validateCommands(JSON.parse('[{"type":"add_prop","kind":"tree","__proto__":{"x":1}}]')).errors.length === 0 && ({} as Record<string, unknown>).x === undefined);
ok("remove is destructive", isDestructive(validateCommands([{ type: "remove_object", object: "a" }]).commands));
ok("add is not destructive", !isDestructive(good.commands));
ok("describe works for all", good.commands.every((c) => describeCommand(c).length > 3));

// reply parsing
const p1 = parseReply('Sure!\n```json\n{"commands":[{"type":"add_prop","kind":"tree"}]}\n```\nNote: skipped the dog.');
ok("code block + chatter", p1.commands?.length === 1);
ok("bare array", parseReply('[{"type":"add_prop","kind":"tree"}]').commands?.length === 1);
ok("object without fence", parseReply('Here: {"commands":[{"type":"add_prop","kind":"tree"}]} thanks').commands?.length === 1);
ok("no json -> error", !!parseReply("hello there").error);
ok("broken json -> error", !!parseReply('```json\n{"commands":[{"type":\n```').error);
ok("empty -> error", !!parseReply("").error);

// project files
const p = createEmptyProject("t");
ok("new project parses", parseProject(JSON.parse(JSON.stringify(p))).ok);
const old = { ...JSON.parse(JSON.stringify(p)), scenes: [{ id: "s", name: "Old", objects: [] }] };
const parsedOld = parseProject(old);
ok("old scene without new fields still loads", parsedOld.ok && parsedOld.project.scenes[0]!.environment.ground.color.length > 0);
ok("bad lighting rejected", !parseProject({ ...old, scenes: [{ id: "s", name: "x", lighting: { sunElevation: 500 } }] }).ok);
ok("old scene gets the ink outline on by default", parsedOld.ok && parsedOld.project.scenes[0]!.look.outline.enabled === true && parsedOld.project.scenes[0]!.look.outline.thickness === 1);
ok("bad outline width rejected", !parseProject({ ...old, scenes: [{ id: "s", name: "x", look: { outline: { thickness: 99 } } }] }).ok);
ok("garbage rejected", !parseProject("nope").ok && !parseProject(null).ok && !parseProject({}).ok);

console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
