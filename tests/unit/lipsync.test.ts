import { visemeWeights, autoMapMorphs, detectRig, lipPose, VISEMES } from "../../apps/web/src/lib/lipsync/visemes.ts";
import { suggestVisemes } from "../../apps/web/src/lib/lipsync/auto.ts";
let fail = 0;
const ok = (n: string, c: boolean) => { if (!c) { fail++; console.log("FAIL", n); } else console.log("ok  ", n); };
const k = (t: number, id: number, a = 1) => ({ t, v: [id, a], ease: "hold" as const });
const keys = [k(1, 1), k(2, 0), k(3, 4, 0.5)];
const near = (a: number | undefined, b: number, e = 1e-6) => Math.abs((a ?? 0) - b) < e;
const vroid = ["Face_Blendshape.Fcl_MTH_Neutral", "Face_Blendshape.Fcl_MTH_Close", "Face_Blendshape.Fcl_MTH_A", "Face_Blendshape.Fcl_MTH_I", "Face_Blendshape.Fcl_MTH_U", "Face_Blendshape.Fcl_MTH_E", "Face_Blendshape.Fcl_MTH_O", "Face_Blendshape.Fcl_MTH_Joy"];
const vm = autoMapMorphs(vroid);
ok("VRoid vowels map to Fcl_MTH_A/E/I/O/U", vm.A?.[0]?.morph.endsWith("MTH_A") === true && vm.E?.[0]?.morph.endsWith("MTH_E") === true && vm.I?.[0]?.morph.endsWith("MTH_I") === true && vm.O?.[0]?.morph.endsWith("MTH_O") === true && vm.U?.[0]?.morph.endsWith("MTH_U") === true);
ok("VRoid closed lips map to Fcl_MTH_Close", vm.MBP?.[0]?.morph.endsWith("MTH_Close") === true);
ok("VRoid model gets the morph rig", detectRig(vroid, []).mode === "morph");
ok("before first key: nothing", Object.keys(visemeWeights(keys, 0)).length === 0);
ok("on key A: A=1", near(visemeWeights(keys, 1)[1], 1));
ok("holds A between keys", near(visemeWeights(keys, 1.5)[1], 1));
ok("blends to rest near next key", visemeWeights(keys, 1.97)[1]! < 1 && visemeWeights(keys, 1.97)[1]! > 0);
ok("at rest key: A gone", near(visemeWeights(keys, 2)[1], 0) && near(visemeWeights(keys, 2)[0], 1));
ok("amount scales", near(visemeWeights(keys, 3.5)[4], 0.5));
ok("before first key, ramp in", visemeWeights(keys, 0.98)[1]! > 0);
ok("weights sum <= 1-ish", Object.values(visemeWeights(keys, 1.98)).reduce((a, b) => a + b, 0) <= 1.0001);

const m = autoMapMorphs(["viseme_aa", "viseme_E", "viseme_PP", "browUp"]);
ok("oculus map", m.A?.[0]?.morph === "viseme_aa" && m.MBP?.[0]?.morph === "viseme_PP" && !m.I);
const ar = autoMapMorphs(["jawOpen", "mouthFunnel", "mouthPucker", "mouthSmileLeft", "mouthClose"]);
ok("arkit map", ar.A?.[0]?.morph === "jawOpen" && ar.O?.some((x) => x.morph === "mouthFunnel") && ar.MBP?.[0]?.morph === "mouthClose");
const gen = autoMapMorphs(["Angry", "Sad", "MouthOpen"]);
ok("generic mouth open", gen.A?.[0]?.morph === "MouthOpen");
ok("robot expressions are not mouths", Object.keys(autoMapMorphs(["Angry", "Surprised", "Sad"])).length === 0);
ok("detect: morph", detectRig(["viseme_aa"], ["Head"]).mode === "morph");
ok("detect: jaw", detectRig([], ["Head", "Jaw"]).mode === "jaw");
ok("detect: sprite on head", detectRig([], ["Hips", "Head"]).sprite?.bone === "Head");
ok("detect: nothing", detectRig([], []).mode === "none");

const lp = lipPose({ mode: "morph", morphs: { A: [{ morph: "x", weight: 1 }], O: [{ morph: "x", weight: 0.5 }] } }, { 1: 0.5, 4: 1 });
ok("morph pose adds and clamps", near(lp.morphs.x, 1));
const jp = lipPose({ mode: "jaw", morphs: {}, jaw: { bone: "Jaw", axis: "x", angle: 0.4 } }, { 1: 1 });
ok("jaw opens by angle", near(jp.bones.Jaw?.[0], 0.4));
ok("rest does not open jaw", near(lipPose({ mode: "jaw", morphs: {}, jaw: { bone: "Jaw", axis: "x", angle: 0.4 } }, { 0: 1 }).bones.Jaw?.[0], 0));

// speech-like signal: bursts at 0.5-1, 1.5-2, 2.5-3 s
const sr = 44100;
const data = new Float32Array(sr * 4);
for (let i = 0; i < data.length; i++) { const t = i / sr; const a = (t >= 0.5 && t < 1) || (t >= 2.5 && t < 3) ? 0.7 : t >= 1.5 && t < 2 ? 0.3 : 0; data[i] = Math.sin(2 * Math.PI * 180 * t) * a; }
const buf = { sampleRate: sr, length: data.length, numberOfChannels: 1, getChannelData: () => data, duration: 4 } as unknown as AudioBuffer;
const s = suggestVisemes(buf, 0, 4, 10);
const speech = s.filter((x) => x.viseme !== 0);
ok("starts silent or rest", s.length > 0);
ok("three onsets near 10.5, 11.5, 12.5", [10.5, 11.5, 12.5].every((t) => s.some((x) => x.viseme !== 0 && Math.abs(x.t - t) < 0.06)));
ok("rests after each burst", [11, 12, 13].every((t) => s.some((x) => x.viseme === 0 && Math.abs(x.t - t) < 0.08)));
ok("quiet burst is smaller amount", Math.max(...s.filter((x) => x.t > 11.4 && x.t < 12).map((x) => x.amount)) < Math.max(...s.filter((x) => x.t > 10.4 && x.t < 11).map((x) => x.amount)));
ok("not absurdly many keys", s.length < 40);
console.log("keys:", s.map((x) => `${x.t.toFixed(2)}:${VISEMES[x.viseme]!.letter}:${x.amount.toFixed(2)}`).join(" "));
console.log(fail ? `${fail} FAILED` : "ALL PASS");
