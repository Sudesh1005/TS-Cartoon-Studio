import type { Environment, Lighting, PropKind, SceneObject } from "@cartoon/schema";

export type PresetId = "village" | "forest" | "school" | "house" | "city" | "garden" | "street";

export interface Preset {
  id: PresetId;
  label: string;
  environment: Environment;
  lighting: Lighting;
  build: () => SceneObject[];
}

export const PROP_LABEL: Record<PropKind, string> = {
  tree: "Tree", pine: "Pine", bush: "Bush", rock: "Rock", house: "House",
  building: "Building", road: "Road", lamp: "Lamp", bench: "Bench", fence: "Fence",
};

/** Props are modelled small; these sizes look right next to a ~1.8 m character. */
const DEFAULT_SCALE: Record<PropKind, number> = {
  tree: 1.3, pine: 1.3, bush: 1.2, rock: 1.2, house: 1.7, building: 1.3, road: 1, lamp: 1.5, bench: 1.3, fence: 1.3,
};

export const PROP_COLOR: Record<PropKind, string> = {
  tree: "#4caf50", pine: "#2e7d4f", bush: "#5cb85c", rock: "#9aa0a6", house: "#f4d9a8",
  building: "#9fb4c7", road: "#3b3f45", lamp: "#ffd966", bench: "#8b5a2b", fence: "#d9b382",
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;
const HOUSE_COLORS = ["#f4d9a8", "#f2b8a2", "#bde0c4", "#c5d5f0", "#f7e08a", "#e8c1d8"];
const BUILDING_COLORS = ["#9fb4c7", "#b9a8c9", "#c9b8a0", "#8fa3a8", "#a9b3be"];

export function makeProp(
  kind: PropKind,
  x: number,
  z: number,
  o: { rot?: number; s?: [number, number, number] | number; color?: string; name?: string } = {},
): SceneObject {
  const d = DEFAULT_SCALE[kind];
  const s = typeof o.s === "number" ? ([o.s, o.s, o.s] as [number, number, number]) : (o.s ?? [d, d, d]);
  return {
    id: crypto.randomUUID(),
    name: o.name ?? PROP_LABEL[kind],
    kind: "prop",
    prop: kind,
    position: [x, 0, z],
    rotation: [0, o.rot ?? 0, 0],
    scale: s,
    color: o.color ?? PROP_COLOR[kind],
    visible: true,
  };
}

const treeAt = (x: number, z: number) =>
  Math.random() < 0.35
    ? makeProp("pine", x, z, { s: rnd(0.9, 1.5), rot: rnd(0, 6) })
    : makeProp("tree", x, z, { s: rnd(0.9, 1.5), rot: rnd(0, 6), color: pick(["#4caf50", "#5cb85c", "#3f9e4d"]) });

/** Random points in a ring, keeping a clear area in the middle. */
function ring(n: number, rMin: number, rMax: number, make: (x: number, z: number) => SceneObject) {
  return Array.from({ length: n }, () => {
    const a = rnd(0, Math.PI * 2);
    const r = rnd(rMin, rMax);
    return make(Math.cos(a) * r, Math.sin(a) * r);
  });
}

const base = (o: Partial<Environment>): Environment => ({
  background: { type: "sky", color: "#9ad1ff", skyTop: "#4a90e2", skyBottom: "#cfeaff" },
  fog: { enabled: false, color: "#cfeaff", near: 15, far: 80 },
  ground: { visible: true, color: "#6fbf5a", size: 60 },
  ...o,
});
const sun = (o: Partial<Lighting> = {}): Lighting => ({
  ambient: 0.9, sunIntensity: 1.5, sunColor: "#ffffff", sunAzimuth: 45, sunElevation: 55, shadows: true, ...o,
});

export const PRESETS: Preset[] = [
  {
    id: "village",
    label: "Village",
    environment: base({}),
    lighting: sun(),
    build: () => [
      makeProp("road", 0, 0, { s: [1.6, 1, 5] }),
      ...[-9, -3, 3, 9].flatMap((z) => [
        makeProp("house", -5, z, { rot: Math.PI / 2, color: pick(HOUSE_COLORS) }),
        makeProp("house", 5, z + rnd(-1, 1), { rot: -Math.PI / 2, color: pick(HOUSE_COLORS) }),
      ]),
      makeProp("lamp", -2.4, -6), makeProp("lamp", 2.4, 6),
      ...ring(10, 11, 24, treeAt),
      ...ring(6, 9, 20, (x, z) => makeProp("bush", x, z, { s: rnd(0.8, 1.3) })),
    ],
  },
  {
    id: "forest",
    label: "Forest",
    environment: base({
      background: { type: "sky", color: "#9ad1ff", skyTop: "#5f8f6b", skyBottom: "#cfe5c8" },
      fog: { enabled: true, color: "#bcd8b8", near: 8, far: 45 },
      ground: { visible: true, color: "#3d7a3a", size: 80 },
    }),
    lighting: sun({ ambient: 0.7, sunIntensity: 1.1, sunElevation: 40, sunColor: "#fff1cf" }),
    build: () => [
      ...ring(46, 4, 30, treeAt),
      ...ring(10, 3, 22, (x, z) => makeProp("rock", x, z, { s: rnd(0.6, 1.6), rot: rnd(0, 6) })),
      ...ring(14, 3, 22, (x, z) => makeProp("bush", x, z, { s: rnd(0.8, 1.4) })),
    ],
  },
  {
    id: "school",
    label: "School",
    environment: base({ ground: { visible: true, color: "#7bc96f", size: 60 } }),
    lighting: sun(),
    build: () => [
      makeProp("building", 0, -9, { s: [4, 1.6, 2], color: "#e8c58a", name: "School building" }),
      ...[-6, -3, 0, 3, 6].map((x) => makeProp("fence", x, 5, { color: "#7a8a99" })),
      makeProp("road", 0, 11, { rot: Math.PI / 2, s: [1.6, 1, 6] }),
      ...[-9, 9].map((x) => treeAt(x, -2)),
      ...[-7, 7].map((x) => makeProp("bench", x, 1.5, { rot: Math.PI })),
      makeProp("lamp", -4, 2), makeProp("lamp", 4, 2),
    ],
  },
  {
    id: "house",
    label: "House",
    environment: base({
      background: { type: "sky", color: "#9ad1ff", skyTop: "#6bb3f5", skyBottom: "#fff1d6" },
      ground: { visible: true, color: "#78c26a", size: 50 },
    }),
    lighting: sun({ sunAzimuth: 120 }),
    build: () => [
      makeProp("house", 0, -4, { s: 2, color: "#f2b8a2", name: "Main house" }),
      ...[-4.5, -1.5, 1.5, 4.5].map((x) => makeProp("fence", x, 4, { color: "#ffffff" })),
      makeProp("tree", -7, -3, { s: 1.4 }), makeProp("tree", 7, -5, { s: 1.2 }),
      makeProp("bush", -3, -1.5), makeProp("bush", 3, -1.5), makeProp("lamp", 2.5, 2),
      makeProp("bench", -5, 1, { rot: 0.4 }),
    ],
  },
  {
    id: "city",
    label: "City",
    environment: base({
      background: { type: "sky", color: "#9ad1ff", skyTop: "#7aa7d9", skyBottom: "#e8eef5" },
      fog: { enabled: true, color: "#dfe6ee", near: 25, far: 110 },
      ground: { visible: true, color: "#5a5d63", size: 120 },
    }),
    lighting: sun({ sunElevation: 50 }),
    build: () => {
      const out: SceneObject[] = [
        makeProp("road", 0, 0, { s: [1.8, 1, 8] }),
        makeProp("road", 0, 0, { rot: Math.PI / 2, s: [1.8, 1, 8] }),
      ];
      for (const x of [-12, -7, 7, 12]) {
        for (const z of [-18, -11, -4, 4, 11, 18]) {
          out.push(makeProp("building", x, z, { s: [1.2, rnd(0.7, 2.2), 1.2], color: pick(BUILDING_COLORS) }));
        }
      }
      for (const z of [-8, 8]) out.push(makeProp("lamp", 2.6, z), makeProp("lamp", -2.6, z));
      return out;
    },
  },
  {
    id: "garden",
    label: "Garden",
    environment: base({ ground: { visible: true, color: "#5fcf6a", size: 40 } }),
    lighting: sun({ ambient: 1.1 }),
    build: () => [
      ...[-3, 0, 3].flatMap((x) => [makeProp("fence", x, -6, { color: "#ffffff" }), makeProp("fence", x, 6, { color: "#ffffff" })]),
      ...[-3, 0, 3].flatMap((z) => [
        makeProp("fence", -6, z, { rot: Math.PI / 2, color: "#ffffff" }),
        makeProp("fence", 6, z, { rot: Math.PI / 2, color: "#ffffff" }),
      ]),
      ...ring(12, 2, 4.8, (x, z) => makeProp("bush", x, z, { color: pick(["#5cb85c", "#e07aa0", "#f2c14e"]), s: rnd(0.6, 1) })),
      makeProp("tree", -4, -4, { s: 1.4 }), makeProp("tree", 4.2, -3.5), makeProp("tree", 3.5, 4, { s: 1.2 }),
      makeProp("bench", 0, 3.5, { rot: Math.PI }), makeProp("bench", -3.5, 0, { rot: Math.PI / 2 }),
      makeProp("lamp", 4.5, 0), makeProp("lamp", -4.5, 4),
      makeProp("rock", 1.5, -2, { s: 0.7 }),
    ],
  },
  {
    id: "street",
    label: "Street",
    environment: base({
      background: { type: "sky", color: "#9ad1ff", skyTop: "#8ab4e0", skyBottom: "#f1e6d2" },
      ground: { visible: true, color: "#6a6d72", size: 80 },
    }),
    lighting: sun({ sunElevation: 35, sunColor: "#ffe2b0" }),
    build: () => [
      makeProp("road", 0, 0, { s: [2, 1, 6] }),
      ...[-15, -9, -3, 3, 9, 15].flatMap((z) => [
        makeProp("building", -6, z, { s: [1.4, rnd(0.6, 1.4), 1.3], rot: Math.PI / 2, color: pick(BUILDING_COLORS) }),
        makeProp("house", 6, z + rnd(-0.5, 0.5), { rot: -Math.PI / 2, color: pick(HOUSE_COLORS) }),
      ]),
      ...[-12, -4, 4, 12].flatMap((z) => [makeProp("lamp", -2.4, z), makeProp("lamp", 2.4, z + 2)]),
      makeProp("bench", 3.3, -7, { rot: -Math.PI / 2 }), makeProp("bench", -3.3, 7, { rot: Math.PI / 2 }),
      makeProp("tree", 4, 0), makeProp("tree", -4, 1),
    ],
  },
];

export const presetById = (id: PresetId) => PRESETS.find((p) => p.id === id)!;
