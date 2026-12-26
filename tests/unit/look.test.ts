import { applyLookPreset, gradeFilter, NEUTRAL_GRADE } from "../../apps/web/src/lib/lookPresets.ts";
import { LookSchema, LightingSchema, createScene, parseProject, createEmptyProject } from "../../packages/schema/src/index.ts";
import { validateCommands, describeCommand } from "../../apps/web/src/lib/commands/validate.ts";
import { COMMAND_REFERENCE } from "../../packages/schema/src/commands.ts";

let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (!cond) fail++;
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra);
};

const look = LookSchema.parse({});
const light = LightingSchema.parse({});
ok("defaults: cartoon, neutral grade, ink line on", look.style === "cartoon" && look.outline.enabled && look.grade.contrast === 1 && look.grade.vignette === 0);

const r = applyLookPreset(look, light, "realistic");
ok("realistic preset: style, no ink line, shadows on", r.look.style === "realistic" && r.look.outline.enabled === false && r.lighting.shadows === true);
ok("realistic preset: lower ambient, warm low sun", r.lighting.ambient < light.ambient && r.lighting.sunElevation < light.sunElevation && r.lighting.sunColor !== light.sunColor);
ok("realistic preset keeps the outline color and width", r.look.outline.color === look.outline.color && r.look.outline.thickness === look.outline.thickness);
ok("realistic preset does not mutate its input", look.style === "cartoon" && look.outline.enabled === true && light.ambient === LightingSchema.parse({}).ambient);
const back = applyLookPreset(r.look, r.lighting, "cartoon");
ok("cartoon preset restores toon, ink line, neutral grade", back.look.style === "cartoon" && back.look.outline.enabled && JSON.stringify(back.look.grade) === JSON.stringify(NEUTRAL_GRADE));
ok("cartoon preset leaves the lighting alone", JSON.stringify(back.lighting) === JSON.stringify(r.lighting));

ok("grade filter: none for neutral, same text for CSS and canvas otherwise", gradeFilter(NEUTRAL_GRADE) === null && gradeFilter({ ...NEUTRAL_GRADE, contrast: 1.1, saturation: 0.9 }) === "contrast(1.1) saturate(0.9)");
ok("vignette alone does not need a filter", gradeFilter({ ...NEUTRAL_GRADE, vignette: 0.5 }) === null);

// schema: old projects load, bad values rejected
const old = createEmptyProject("old", { aspect: "16:9", quality: "draft", fps: 24 } as never);
const oldJson = JSON.parse(JSON.stringify(old));
for (const s of oldJson.scenes) delete s.look;
const parsed = parseProject(oldJson);
ok("old scene without look loads as cartoon", parsed.ok && parsed.project.scenes[0]!.look.style === "cartoon" && parsed.project.scenes[0]!.look.grade.exposure === 1);
ok("bad exposure rejected", !LookSchema.safeParse({ grade: { exposure: 50 } }).success);
ok("unknown style rejected", !LookSchema.safeParse({ style: "oil-painting" }).success);
ok("scene factory gives a cartoon scene", createScene("x").look.style === "cartoon");

// Claude commands
const v = validateCommands([
  { type: "set_look", preset: "realistic" },
  { type: "set_look", style: "realistic", exposure: 1.2, reflections: 0.8, contrast: 1.1, saturation: 0.9, vignette: 0.3, outline: false },
]);
ok("set_look with preset and grade accepted", v.errors.length === 0 && v.commands.length === 2, JSON.stringify(v.errors));
ok("set_look unknown preset rejected", validateCommands([{ type: "set_look", preset: "anime" }]).errors.length === 1);
ok("set_look out of range rejected", validateCommands([{ type: "set_look", contrast: 9 }]).errors.length === 1);
ok("describe preset", describeCommand(v.commands[0]!).includes("realistic"));
ok("reference tells Claude about realistic", COMMAND_REFERENCE.includes("realistic") && COMMAND_REFERENCE.includes("vignette"));

console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
