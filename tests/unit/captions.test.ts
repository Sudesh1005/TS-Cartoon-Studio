import { activeCaption, drawCaption, parseSrt, spreadLines, wrapLines } from "../../apps/web/src/lib/captions.ts";
import { CaptionStyleSchema, createEmptyProject, parseProject, type Caption } from "../../packages/schema/src/index.ts";
import { validateCommands, describeCommand } from "../../apps/web/src/lib/commands/validate.ts";

let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (!cond) fail++;
  console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra);
};

// activeCaption
const caps: Caption[] = [
  { id: "a", start: 0, end: 2, text: "one" },
  { id: "b", start: 2, end: 4, text: "two" },
  { id: "c", start: 3, end: 5, text: "three" },
];
ok("active at 0", activeCaption(caps, 0)?.id === "a");
ok("end is exclusive, next starts", activeCaption(caps, 2)?.id === "b");
ok("later start wins when overlapping", activeCaption(caps, 3.5)?.id === "c");
ok("none after the end", activeCaption(caps, 5) === undefined);
ok("none for undefined list", activeCaption(undefined, 1) === undefined);

// wrapLines (fake measurer: 10 px per character)
const m = { measureText: (s: string) => ({ width: s.length * 10 }) };
ok("short text stays on one line", wrapLines(m, "hello world", 200).length === 1);
const wrapped = wrapLines(m, "aaaa bbbb cccc dddd", 90);
ok("long text wraps without splitting words", wrapped.join(" ") === "aaaa bbbb cccc dddd" && wrapped.every((l) => l.length * 10 <= 90), JSON.stringify(wrapped));
ok("a single very long word is kept whole", wrapLines(m, "supercalifragilistic", 50).length === 1);
ok("explicit line breaks are kept", wrapLines(m, "one\ntwo", 500).length === 2);
ok("Tamil text wraps by words", wrapLines(m, "நில கிணத்துக்குள்ள விழுந்துடுச்சு", 150).length >= 2);
ok("empty text gives no lines", wrapLines(m, "  ", 100).length === 0);

// parseSrt
const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nவணக்கம்\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\n<i>Line one</i>\r\nLine two\r\n\r\nbad block\r\n\r\n3\r\n00:00:07,000 --> 00:00:06,000\r\nbackwards\r\n";
const parsed = parseSrt(srt);
ok("srt: two good blocks kept, bad and backwards skipped", parsed.length === 2, JSON.stringify(parsed));
ok("srt: times parsed", parsed[0]!.start === 1 && parsed[0]!.end === 3.5 && parsed[1]!.start === 4);
ok("srt: Tamil kept, tags stripped, multi-line joined", parsed[0]!.text === "வணக்கம்" && parsed[1]!.text === "Line one\nLine two");
ok("srt: empty file", parseSrt("").length === 0);

// spreadLines
const sp = spreadLines("one\n\n two \nthree", 2, 6);
ok("spread: blank lines dropped", sp.length === 3 && sp[1]!.text === "two");
ok("spread: even split from the start offset", sp[0]!.start === 2 && sp[0]!.end === 4 && sp[2]!.end === 8);
ok("spread: nothing for empty script or zero length", spreadLines("", 0, 5).length === 0 && spreadLines("a", 0, 0).length === 0);

// schema defaults: old projects load, bad style rejected
const style = CaptionStyleSchema.parse({});
ok("style defaults: white text, black outline, lower-middle", style.color === "#ffffff" && style.outlineColor === "#000000" && style.position === 76 && style.bold === true);
ok("style: out-of-range size rejected", !CaptionStyleSchema.safeParse({ size: 50 }).success);
const old = createEmptyProject("old", { aspect: "16:9", quality: "draft", fps: 24 } as never);
const oldJson = JSON.parse(JSON.stringify(old));
delete oldJson.settings.captions;
for (const s of oldJson.scenes) delete s.captions;
const reparsed = parseProject(oldJson);
ok("old project without captions loads with defaults", reparsed.ok && reparsed.project.scenes[0]!.captions.length === 0 && reparsed.project.settings.captions.size === 4.6);
ok("a caption with empty text is rejected", !parseProject({ ...oldJson, scenes: [{ ...oldJson.scenes[0], captions: [{ id: "x", start: 0, end: 1, text: "" }] }] }).ok);

// drawCaption against a recording fake context
const calls: string[] = [];
const ctx = new Proxy({ measureText: (s: string) => ({ width: s.length * 8 }), save() {}, restore() {}, beginPath() {}, roundRect() {}, fill() {}, strokeText: (t: string) => calls.push("stroke:" + t), fillText: (t: string) => calls.push("fill:" + t) } as Record<string, unknown>, {
  set: (o, k, v) => ((o[k as string] = v), true),
}) as unknown as CanvasRenderingContext2D;
drawCaption(ctx, 1080, 1920, "hello", style);
ok("draw: outline stroke comes before the fill", calls.join() === "stroke:hello,fill:hello", calls.join());
calls.length = 0;
drawCaption(ctx, 1080, 1920, "hello", { ...style, outlineWidth: 0 });
ok("draw: no stroke when outline width is 0", calls.join() === "fill:hello");

// Claude commands
const v = validateCommands([
  { type: "add_caption", text: "நில கிணத்துக்குள்ள விழுந்துடுச்சு!", start: 0, end: 2 },
  { type: "set_caption_style", size: 5, position: 80, color: "#ffee00" },
  { type: "clear_captions" },
]);
ok("caption commands accepted", v.errors.length === 0 && v.commands.length === 3, JSON.stringify(v.errors));
ok("caption command with empty text rejected", validateCommands([{ type: "add_caption", text: "", start: 0, end: 1 }]).errors.length === 1);
ok("caption style out of range rejected", validateCommands([{ type: "set_caption_style", size: 99 }]).errors.length === 1);
ok("caption commands have readable descriptions", describeCommand(v.commands[0]!).startsWith("Add subtitle") && describeCommand(v.commands[2]!).includes("subtitles"));

console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
