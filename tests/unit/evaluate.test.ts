import { evaluateScene, sampleKeys, upsertKey } from "../../apps/web/src/lib/animation/evaluate.ts";
let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const K = (t: number, v: number[], ease: any = "linear") => ({ t, v, ease });

eq("empty -> null", sampleKeys([], 1), null);
eq("before first holds first", sampleKeys([K(1, [5]), K(3, [9])], 0), [5]);
eq("after last holds last", sampleKeys([K(1, [5]), K(3, [9])], 10), [9]);
eq("linear midpoint", sampleKeys([K(0, [0]), K(2, [10])], 1), [5]);
eq("hold keeps left value", sampleKeys([K(0, [0], "hold"), K(2, [10])], 1.9), [0]);
eq("hold jumps at next key", sampleKeys([K(0, [0], "hold"), K(2, [10])], 2), [10]);
eq("ease midpoint is 0.5", sampleKeys([K(0, [0], "ease"), K(2, [10])], 1), [5]);
eq("ease quarter is slower than linear", (sampleKeys([K(0, [0], "ease"), K(4, [10])], 1)![0]! < 2.5), true);
eq("easeIn slower early", sampleKeys([K(0, [0], "easeIn"), K(2, [10])], 1), [2.5]);
eq("easeOut faster early", sampleKeys([K(0, [0], "easeOut"), K(2, [10])], 1), [7.5]);
eq("vec3 lerp", sampleKeys([K(0, [0, 0, 0]), K(1, [2, 4, 6])], 0.5), [1, 2, 3]);
eq("many keys picks right segment", sampleKeys([K(0, [0]), K(1, [10]), K(2, [10]), K(3, [0])], 2.5), [5]);
eq("exact key time", sampleKeys([K(0, [0]), K(1, [10]), K(2, [20])], 1), [10]);

const scene = {
  tracks: [
    { id: "a", object: "o1", channel: "position", keys: [K(0, [0, 0, 0]), K(2, [4, 0, 0])] },
    { id: "b", object: "o1", channel: "morph:Smile", keys: [K(0, [0]), K(1, [1])] },
    { id: "c", object: "o1", channel: "bone:Head", keys: [K(0, [0, 0, 0]), K(1, [1, 0, 0])] },
    { id: "d", object: "o1", channel: "visible", keys: [K(0, [1], "hold"), K(1, [0], "hold")] },
    { id: "e", object: "camera", channel: "cam.fov", keys: [K(0, [50]), K(2, [30])] },
  ],
  clips: [
    { id: "c1", object: "o2", clip: "Walk", start: 1, length: 4, loop: true, speed: 1 },
    { id: "c2", object: "o2", clip: "Run", start: 3, length: 2, loop: false, speed: 2 },
  ],
} as any;
const dur = (_: string, c: string) => (c === "Walk" ? 1.5 : 1);
const p = evaluateScene(scene, 1, dur);
eq("position at 1s", p.objects.get("o1")!.position, [2, 0, 0]);
eq("morph at 0.5", evaluateScene(scene, 0.5, dur).objects.get("o1")!.morphs, { Smile: 0.5 });
eq("bone at 1", p.objects.get("o1")!.bones, { Head: [1, 0, 0] });
eq("visible hold at 0.9", evaluateScene(scene, 0.9, dur).objects.get("o1")!.visible, true);
eq("visible hold at 1", p.objects.get("o1")!.visible, false);
eq("camera fov", p.camera, { fov: 40 });
eq("no clip before start", evaluateScene(scene, 0.5, dur).objects.has("o2"), false);
eq("clip loops (Walk, t=2.9 -> local 1.9 % 1.5)", evaluateScene(scene, 2.9, dur).objects.get("o2")!.clip!.time.toFixed(2), "0.40");
eq("later clip wins", evaluateScene(scene, 3.2, dur).objects.get("o2")!.clip!.name, "Run");
eq("non-loop clamps (Run local 0.8*2=1.6 -> 1)", evaluateScene(scene, 3.8, dur).objects.get("o2")!.clip!.time, 1);
eq("after clip ends: none", evaluateScene(scene, 5.1, dur).objects.has("o2"), false);

eq("upsert inserts sorted", upsertKey([K(0, [0]), K(2, [2])], K(1, [1]), 0.01).map((k) => k.t), [0, 1, 2]);
eq("upsert replaces within eps", upsertKey([K(0, [0]), K(1, [1])], K(1.004, [9]), 0.01).map((k) => k.v[0]), [0, 9]);
console.log(fails === 0 ? "ALL PASS" : `${fails} FAILED`);
process.exit(fails ? 1 : 0);
