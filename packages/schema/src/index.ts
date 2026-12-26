import { z } from "zod";

/**
 * Shared project file schema (project.json).
 * Used by the web app (load/save), the render engine, and the server.
 * Bump SCHEMA_VERSION and add a migration when the shape changes.
 */
export const SCHEMA_VERSION = 1;

export const AspectRatioSchema = z.enum(["16:9", "9:16"]);
export const ResolutionSchema = z.enum(["720p", "1080p"]);

/** One subtitle line. Times are seconds from the start of its scene. */
export const CaptionSchema = z.object({
  id: z.string().min(1),
  start: z.number().min(0),
  end: z.number().positive(),
  text: z.string().min(1).max(400),
});

/** How subtitles look in every scene of the video. */
export const CaptionStyleSchema = z.object({
  /** Letter height as a percentage of the frame height. */
  size: z.number().min(2).max(12).default(4.6),
  color: z.string().default("#ffffff"),
  outlineColor: z.string().default("#000000"),
  /** Outline width as a fraction of the letter height. */
  outlineWidth: z.number().min(0).max(0.4).default(0.16),
  /** Dark box behind the text, 0 = none. */
  backgroundOpacity: z.number().min(0).max(1).default(0),
  /** Vertical position of the middle of the text, percent of the frame height from the top. */
  position: z.number().min(10).max(95).default(76),
  bold: z.boolean().default(true),
});

export const ProjectSettingsSchema = z.object({
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).default(30),
  aspect: AspectRatioSchema.default("16:9"),
  resolution: ResolutionSchema.default("720p"),
  captions: CaptionStyleSchema.prefault({}),
});

export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);

/** A reference to a file stored inside the project folder (never embedded). */
export const AssetRefSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["model", "audio", "texture", "background", "animation"]),
  /** Path relative to the project folder, e.g. "Characters/kid.glb" */
  path: z.string().min(1),
  license: z.string().optional(),
  source: z.string().optional(),
  /** Audio only: length in seconds (shown in lists; the file is the truth). */
  duration: z.number().nonnegative().optional(),
});

export const PrimitiveKindSchema = z.enum(['box', 'sphere', 'cylinder', 'cone', 'plane']);
export const PropKindSchema = z.enum([
  'tree', 'pine', 'bush', 'rock', 'house', 'building', 'road', 'lamp', 'bench', 'fence',
]);

/** Per-material look overrides, keyed by material name (see lib/modelParts.ts). */
export const MaterialOverrideSchema = z.object({
  color: z.string().optional(),
  /** Convert to cartoon (cel) shading. */
  toon: z.boolean().optional(),
  /** Replace the base color texture with a texture asset from Project.assets. */
  textureAssetId: z.string().optional(),
});

/**
 * How a character's mouth is driven by the lip-sync (viseme) track.
 *  morph  : visemes blend morph targets (blendshapes) you map below
 *  jaw    : a jaw bone rotates open/closed
 *  sprite : a drawn mouth is attached to a bone and swapped per viseme (works on any model)
 */
export const LipsyncSchema = z.object({
  mode: z.enum(['none', 'morph', 'jaw', 'sprite']).default('none'),
  /** Viseme key (A, E, I, O, U, MBP, FV) -> morph targets with weights */
  morphs: z.record(z.string(), z.array(z.object({ morph: z.string(), weight: z.number().min(0).max(1) }))).default({}),
  jaw: z.object({ bone: z.string(), axis: z.enum(['x', 'y', 'z']).default('x'), angle: z.number().default(0.35) }).optional(),
  sprite: z
    .object({
      bone: z.string(),
      offset: Vec3Schema.default([0, 0, 0.1]),
      size: z.number().positive().default(0.2),
      color: z.string().default('#3b0d12'),
    })
    .optional(),
});

/** Editable state of an imported character model. Everything is optional. */
export const CharacterStateSchema = z.object({
  /** Morph target (blendshape) name -> influence 0..1 */
  morphs: z.record(z.string(), z.number()).default({}),
  /** Bone name -> extra Euler XYZ rotation (radians) added on top of the rest pose */
  bones: z.record(z.string(), Vec3Schema).default({}),
  materials: z.record(z.string(), MaterialOverrideSchema).default({}),
  /** Mesh names hidden (hair, hats, clothes...) */
  hiddenMeshes: z.array(z.string()).default([]),
  lipsync: LipsyncSchema.optional(),
});

/** One thing placed in a scene: a built-in shape or an imported model. */
export const SceneObjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  kind: z.enum(['primitive', 'model', 'prop']),
  primitive: PrimitiveKindSchema.optional(),
  /** For kind 'prop': a built-in procedural prop (tree, house...). Color = main color. */
  prop: PropKindSchema.optional(),
  /** For kind 'model': id of an entry in Project.assets. */
  assetId: z.string().optional(),
  position: Vec3Schema,
  /** Euler XYZ in radians. */
  rotation: Vec3Schema,
  scale: Vec3Schema,
  color: z.string().default('#cfd3dc'),
  visible: z.boolean().default(true),
  character: CharacterStateSchema.optional(),
});

export const BackgroundSchema = z.object({
  /** sky = top/bottom gradient, color = flat color, image = picture from a texture asset */
  type: z.enum(['sky', 'color', 'image']).default('sky'),
  color: z.string().default('#9ad1ff'),
  skyTop: z.string().default('#4a90e2'),
  skyBottom: z.string().default('#cfeaff'),
  imageAssetId: z.string().optional(),
});

export const EnvironmentSchema = z.object({
  background: BackgroundSchema.prefault({}),
  fog: z
    .object({
      enabled: z.boolean().default(false),
      color: z.string().default('#cfeaff'),
      near: z.number().min(0).default(15),
      far: z.number().positive().default(80),
    })
    .prefault({}),
  ground: z
    .object({
      visible: z.boolean().default(true),
      color: z.string().default('#6fbf5a'),
      size: z.number().positive().default(60),
    })
    .prefault({}),
});

export const LightingSchema = z.object({
  ambient: z.number().min(0).max(3).default(0.9),
  sunIntensity: z.number().min(0).max(5).default(1.5),
  sunColor: z.string().default('#ffffff'),
  /** Degrees, 0..360: compass direction the sun shines from. */
  sunAzimuth: z.number().default(45),
  /** Degrees above the horizon, 5..90. */
  sunElevation: z.number().min(5).max(90).default(55),
  shadows: z.boolean().default(true),
});

/** Color grade applied to the finished picture (same in the editor preview, the browser export and the GitHub render). */
export const GradeSchema = z.object({
  /** Brightness through the tone mapper. 1 = unchanged. */
  exposure: z.number().min(0.3).max(3).default(1),
  contrast: z.number().min(0.5).max(1.8).default(1),
  saturation: z.number().min(0).max(2).default(1),
  /** Dark corners, 0 = none. */
  vignette: z.number().min(0).max(1).default(0),
});

/** Look of a scene: cartoon (toon shading + ink line) or realistic (PBR materials + image-based light), plus a color grade. */
export const LookSchema = z.object({
  style: z.enum(['cartoon', 'realistic']).default('cartoon'),
  /** Strength of the image-based light (soft sky light and reflections) in the realistic look. */
  reflections: z.number().min(0).max(3).default(0.5),
  grade: GradeSchema.prefault({}),
  outline: z
    .object({
      enabled: z.boolean().default(true),
      color: z.string().default('#1b1b2f'),
      /** Multiplier of the base line width (about 2 cm in world units). */
      thickness: z.number().min(0.2).max(4).default(1),
    })
    .prefault({}),
});

/** The camera used when this scene is rendered. */
export const SceneCameraSchema = z.object({
  position: Vec3Schema,
  target: Vec3Schema,
  fov: z.number().min(15).max(100).default(50),
});

/** How the value eases from this keyframe to the next one. */
export const EaseSchema = z.enum(['linear', 'ease', 'easeIn', 'easeOut', 'hold']);

export const KeyframeSchema = z.object({
  /** Seconds from the start of the scene. */
  t: z.number().min(0),
  /** position/rotation/scale/bone: [x,y,z]. morph/fov: [n]. visible: [0 or 1]. */
  v: z.array(z.number()).min(1).max(3),
  ease: EaseSchema.default('ease'),
});

/**
 * One animated property. `object` is a scene object id, or 'camera'.
 * channel: position | rotation | scale | visible | morph:<name> | bone:<name>
 *          | cam.position | cam.target | cam.fov
 */
export const TrackSchema = z.object({
  id: z.string().min(1),
  object: z.string().min(1),
  channel: z.string().min(1),
  keys: z.array(KeyframeSchema).default([]),
});

/** A built-in animation clip (Walking, Run...) of a model, placed on the timeline. */
export const ClipInstanceSchema = z.object({
  id: z.string().min(1),
  object: z.string().min(1),
  clip: z.string().min(1),
  start: z.number().min(0),
  /** How long the clip plays on the timeline (it repeats if loop is on). */
  length: z.number().positive(),
  loop: z.boolean().default(true),
  speed: z.number().positive().default(1),
});

/** A lane in the audio timeline. */
export const AudioTrackSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['voice', 'music', 'sfx']),
  volume: z.number().min(0).max(2).default(1),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
});

/** A piece of an audio asset placed on a track. start = timeline seconds, offset = seconds into the file. */
export const AudioClipSchema = z.object({
  id: z.string().min(1),
  track: z.string().min(1),
  asset: z.string().min(1),
  start: z.number().min(0),
  offset: z.number().min(0).default(0),
  length: z.number().positive(),
  volume: z.number().min(0).max(2).default(1),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
});

/** What happens between this scene and the next one in the exported video. */
export const SceneTransitionSchema = z.object({
  type: z.enum(['cut', 'fade']).default('cut'),
  /** Fade through black: total seconds (half out of this scene, half into the next). */
  duration: z.number().min(0.2).max(4).default(1),
});

export const SceneSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  duration: z.number().positive().default(10),
  objects: z.array(SceneObjectSchema).default([]),
  environment: EnvironmentSchema.prefault({}),
  lighting: LightingSchema.prefault({}),
  look: LookSchema.prefault({}),
  camera: SceneCameraSchema.optional(),
  tracks: z.array(TrackSchema).default([]),
  clips: z.array(ClipInstanceSchema).default([]),
  audioTracks: z.array(AudioTrackSchema).default([]),
  audioClips: z.array(AudioClipSchema).default([]),
  captions: z.array(CaptionSchema).default([]),
  transition: SceneTransitionSchema.prefault({}),
});

export const ProjectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  createdAt: z.string(),
  updatedAt: z.string(),
  settings: ProjectSettingsSchema,
  assets: z.array(AssetRefSchema).default([]),
  scenes: z.array(SceneSchema).default([]),
});

export type SceneTransition = z.infer<typeof SceneTransitionSchema>;
export type AudioTrack = z.infer<typeof AudioTrackSchema>;
export type AudioClip = z.infer<typeof AudioClipSchema>;
export type AspectRatio = z.infer<typeof AspectRatioSchema>;
export type Resolution = z.infer<typeof ResolutionSchema>;
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;
export type AssetRef = z.infer<typeof AssetRefSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type MaterialOverride = z.infer<typeof MaterialOverrideSchema>;
export type Lipsync = z.infer<typeof LipsyncSchema>;
export type CharacterState = z.infer<typeof CharacterStateSchema>;
export type SceneObject = z.infer<typeof SceneObjectSchema>;
export type Ease = z.infer<typeof EaseSchema>;
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type Track = z.infer<typeof TrackSchema>;
export type ClipInstance = z.infer<typeof ClipInstanceSchema>;
export type PropKind = z.infer<typeof PropKindSchema>;
export type Environment = z.infer<typeof EnvironmentSchema>;
export type Lighting = z.infer<typeof LightingSchema>;
export type Look = z.infer<typeof LookSchema>;
export type Caption = z.infer<typeof CaptionSchema>;
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;
export type SceneCamera = z.infer<typeof SceneCameraSchema>;
export type PrimitiveKind = z.infer<typeof PrimitiveKindSchema>;
export type Project = z.infer<typeof ProjectSchema>;

/** A new empty scene with default look (sky, green ground, sun). */
export function createScene(name: string, duration = 10): Scene {
  return SceneSchema.parse({ id: crypto.randomUUID(), name, duration });
}

export function createEmptyProject(name: string): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: crypto.randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    settings: { fps: 30, aspect: "16:9", resolution: "720p", captions: CaptionStyleSchema.parse({}) },
    assets: [],
    scenes: [createScene("Scene 1")],
  };
}

/** Pixel size for a resolution + aspect combination. */
export function frameSize(
  resolution: Resolution,
  aspect: AspectRatio,
): { width: number; height: number } {
  const short = resolution === "720p" ? 720 : 1080;
  const long = Math.round((short * 16) / 9);
  return aspect === "16:9"
    ? { width: long, height: short }
    : { width: short, height: long };
}

/** Parse + validate untrusted JSON (file picked by the user, ZIP import...). */
export function parseProject(json: unknown):
  | { ok: true; project: Project }
  | { ok: false; error: string } {
  const r = ProjectSchema.safeParse(json);
  if (r.success) return { ok: true, project: r.data };
  return {
    ok: false,
    error: r.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; "),
  };
}
