import { COMMAND_REFERENCE } from "../../packages/schema/src/commands.ts";
import { validateCommands, isDestructive, describeCommand } from "../../apps/web/src/lib/commands/validate.ts";

let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (!cond) fail++;
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra);
};

const good = [
  { type: "duplicate_scene" },
  { type: "duplicate_scene", scene: "Scene 1" },
  { type: "remove_scene", scene: "Scene 2" },
  { type: "move_scene", scene: "Scene 2", direction: "earlier" },
  { type: "set_transition", kind: "fade", duration: 1.5 },
  { type: "set_project", aspect: "9:16", resolution: "1080p", fps: 30 },
  { type: "set_background", kind: "image", texture: "village.jpg" },
  { type: "set_background", kind: "color", color: "#112233" },
  { type: "duplicate_object", object: "Tree", name: "Tree 2" },
  { type: "remove_keyframes", object: "Robot" },
  { type: "remove_keyframes", object: "Robot", channel: "bone:Head", from: 1, to: 2 },
  { type: "remove_clip", object: "Robot", clip: "Walking" },
  { type: "set_bone", object: "Robot", bone: "Head", rotation_deg: [0, 20, 0] },
  { type: "set_bone", object: "Robot", bone: "Head", rotation_deg: [0, 20, 0], time: 2 },
  { type: "set_character", object: "Robot", toon: true, hide_meshes: ["Hat"], materials: [{ material: "Skin", color: "#ffccaa", texture: "face.png" }] },
  { type: "set_texture", object: "Robot", texture: "skin.png" },
  { type: "set_lipsync_rig", object: "Robot", mode: "auto" },
  { type: "set_lipsync_rig", object: "Robot", mode: "jaw", jaw_bone: "Jaw" },
  { type: "generate_lipsync", object: "Robot", sensitivity: 0.4 },
  { type: "add_audio_track", kind: "music", name: "Score" },
  { type: "place_audio", asset: "voice.wav", kind: "voice", start: 0.5, volume: 1, fade_in: 0.2 },
  { type: "set_audio_clip", asset: "voice.wav", at: 0.5, volume: 0.8 },
  { type: "remove_audio_clip", asset: "voice.wav" },
  { type: "set_audio_track", track: "Music 1", volume: 0.3, mute: false },
  { type: "fit_scene_to_audio" },
];
const v = validateCommands(good);
ok("all new commands accepted", v.errors.length === 0 && v.commands.length === good.length, JSON.stringify(v.errors));
for (const c of v.commands) ok(`described: ${c.type}`, describeCommand(c).length > 3 && !describeCommand(c).includes("undefined"), describeCommand(c));

const bad: [string, unknown][] = [
  ["move_scene bad direction", { type: "move_scene", scene: "A", direction: "up" }],
  ["set_project bad fps", { type: "set_project", fps: 25 }],
  ["set_project bad resolution", { type: "set_project", resolution: "4k" }],
  ["set_transition too long", { type: "set_transition", kind: "fade", duration: 30 }],
  ["set_bone missing rotation", { type: "set_bone", object: "R", bone: "H" }],
  ["set_bone wrong vector length", { type: "set_bone", object: "R", bone: "H", rotation_deg: [1, 2] }],
  ["place_audio missing start", { type: "place_audio", asset: "a.wav" }],
  ["place_audio volume too high", { type: "place_audio", asset: "a.wav", start: 0, volume: 9 }],
  ["set_character bad color", { type: "set_character", object: "R", materials: [{ material: "x", color: "red" }] }],
  ["set_lipsync_rig bad mode", { type: "set_lipsync_rig", object: "R", mode: "teeth" }],
  ["generate_lipsync sensitivity 0", { type: "generate_lipsync", object: "R", sensitivity: 0 }],
  ["remove_scene without scene", { type: "remove_scene" }],
];
for (const [name, c] of bad) ok(`rejected: ${name}`, validateCommands([c]).errors.length === 1);

for (const t of ["remove_scene", "remove_keyframes", "remove_clip", "remove_audio_clip", "remove_object"]) {
  const c = validateCommands([{ type: t, object: "R", scene: "S", asset: "a.wav" }]).commands;
  ok(`${t} asks the user first`, isDestructive(c));
}
ok("harmless commands do not ask", !isDestructive(validateCommands([{ type: "place_audio", asset: "a.wav", start: 0 }, { type: "set_bone", object: "R", bone: "H", rotation_deg: [0, 0, 0] }]).commands));
ok("destructive command inside a longer batch is still caught", isDestructive(validateCommands([{ type: "fit_scene_to_audio" }, { type: "remove_scene", scene: "S" }]).commands));
ok("reference explains the tools", ["import_files", "project_action", "library_action", "export_video"].every((t) => COMMAND_REFERENCE.includes(t)));

console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
