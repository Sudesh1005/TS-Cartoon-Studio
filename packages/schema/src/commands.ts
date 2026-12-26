import { z } from 'zod';
import { EaseSchema, PrimitiveKindSchema, PropKindSchema } from './index.js';

/**
 * The AI command language (Phase 10).
 *
 * An assistant (Claude Desktop through MCP, or a pasted chat reply) never edits the project directly. It sends a list
 * of these commands; the editor validates every one and runs them through the same undoable actions the UI uses.
 * Units: metres, seconds, degrees. Y is up. Objects are referred to by their name (or id).
 */

const num = z.number().finite();
const V3 = z.tuple([num, num, num]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must look like #aabbcc');
const ref = z.string().min(1).max(120);
const time = z.number().finite().min(0).max(3600);

export const VISEME_NAMES = ['REST', 'A', 'E', 'I', 'O', 'U', 'MBP', 'FV'] as const;
export const PRESET_NAMES = ['village', 'forest', 'school', 'house', 'city', 'garden', 'street'] as const;

export const CommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('add_primitive'),
    kind: PrimitiveKindSchema,
    name: ref.optional(),
    position: V3.optional(),
    scale: V3.optional(),
    color: color.optional(),
  }),
  z.object({
    type: z.literal('add_prop'),
    kind: PropKindSchema,
    name: ref.optional(),
    position: V3.optional(),
    rotation_y_deg: num.optional(),
    scale: V3.optional(),
    color: color.optional(),
  }),
  z.object({
    type: z.literal('add_model'),
    /** Name of an imported model (see get_studio_state -> models). */
    asset: ref,
    name: ref.optional(),
    position: V3.optional(),
    rotation_y_deg: num.optional(),
    /** Wanted height in metres (the model is scaled to fit). */
    height: z.number().positive().max(100).optional(),
  }),
  z.object({
    type: z.literal('update_object'),
    object: ref,
    new_name: ref.optional(),
    position: V3.optional(),
    rotation_deg: V3.optional(),
    scale: V3.optional(),
    color: color.optional(),
    visible: z.boolean().optional(),
  }),
  z.object({ type: z.literal('remove_object'), object: ref }),
  z.object({
    type: z.literal('apply_preset'),
    preset: z.enum(PRESET_NAMES),
    /** Also place the preset's houses, trees, roads... (default true). */
    with_objects: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('set_environment'),
    sky_top: color.optional(),
    sky_bottom: color.optional(),
    background_color: color.optional(),
    ground_color: color.optional(),
    ground_visible: z.boolean().optional(),
    fog: z
      .object({ enabled: z.boolean().optional(), color: color.optional(), near: num.min(0).optional(), far: num.positive().optional() })
      .optional(),
  }),
  z.object({
    type: z.literal('set_lighting'),
    ambient: num.min(0).max(3).optional(),
    sun_intensity: num.min(0).max(5).optional(),
    sun_color: color.optional(),
    sun_azimuth_deg: num.optional(),
    sun_elevation_deg: num.min(5).max(90).optional(),
    shadows: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('set_look'),
    preset: z.enum(['cartoon', 'realistic']).optional(),
    style: z.enum(['cartoon', 'realistic']).optional(),
    exposure: num.min(0.3).max(3).optional(),
    reflections: num.min(0).max(3).optional(),
    contrast: num.min(0.5).max(1.8).optional(),
    saturation: num.min(0).max(2).optional(),
    vignette: num.min(0).max(1).optional(),
    outline: z.boolean().optional(),
    outline_color: color.optional(),
    outline_thickness: num.min(0.2).max(4).optional(),
  }),
  z.object({
    type: z.literal('add_caption'),
    text: z.string().min(1).max(400),
    start: num.min(0),
    end: num.min(0),
  }),
  z.object({ type: z.literal('clear_captions') }),
  z.object({
    type: z.literal('set_caption_style'),
    size: num.min(2).max(12).optional(),
    position: num.min(10).max(95).optional(),
    color: color.optional(),
    outline_color: color.optional(),
    outline_width: num.min(0).max(0.4).optional(),
    background_opacity: num.min(0).max(1).optional(),
    bold: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('set_camera'),
    position: V3,
    target: V3,
    fov: num.min(15).max(100).optional(),
  }),
  z.object({ type: z.literal('add_scene'), name: ref.optional(), duration: z.number().positive().max(600).optional() }),
  z.object({ type: z.literal('select_scene'), scene: ref }),
  z.object({
    type: z.literal('set_scene'),
    name: ref.optional(),
    duration: z.number().positive().max(600).optional(),
  }),
  z.object({
    type: z.literal('set_keyframe'),
    object: ref,
    channel: z.enum(['position', 'rotation_deg', 'scale']),
    time,
    value: V3,
    ease: EaseSchema.optional(),
  }),
  z.object({
    type: z.literal('set_expression'),
    object: ref,
    /** Morph target (blendshape) name, e.g. "Angry". */
    morph: ref,
    time,
    value: num.min(0).max(1),
  }),
  z.object({
    type: z.literal('set_camera_key'),
    time,
    position: V3,
    target: V3,
    fov: num.min(15).max(100).optional(),
  }),
  z.object({
    type: z.literal('add_animation_clip'),
    object: ref,
    /** Name of one of the model's built-in clips, e.g. "Walking". */
    clip: ref,
    start: time,
    /** Seconds on the timeline (default: the clip's own length). */
    length: z.number().positive().max(600).optional(),
    loop: z.boolean().optional(),
    speed: z.number().positive().max(10).optional(),
  }),
  z.object({
    type: z.literal('set_mouth'),
    object: ref,
    time,
    viseme: z.enum(VISEME_NAMES),
    /** 0..1, default 1. */
    amount: num.min(0).max(1).optional(),
  }),
]);

export type Command = z.infer<typeof CommandSchema>;
export const MAX_COMMANDS = 200;

export const CommandBatchSchema = z.object({
  commands: z.array(z.unknown()).min(1).max(MAX_COMMANDS),
});

/** Text version of the language, handed to the assistant (MCP tool description and the copy-paste prompt). */
export const COMMAND_REFERENCE = `Commands are JSON objects with a "type". Units: metres, seconds, degrees. Y is up. Colors are "#rrggbb".
Refer to objects by name (the name you gave them, or the one shown by get_studio_state). Times are seconds from the start of the active scene.

add_primitive   {type, kind: box|sphere|cylinder|cone|plane, name?, position?[x,y,z], scale?[x,y,z], color?}
add_prop        {type, kind: tree|pine|bush|rock|house|building|road|lamp|bench|fence, name?, position?, rotation_y_deg?, scale?, color?}
add_model       {type, asset (name of an imported model), name?, position?, rotation_y_deg?, height? (metres)}
update_object   {type, object, new_name?, position?, rotation_deg?[x,y,z], scale?, color?, visible?}
remove_object   {type, object}
apply_preset    {type, preset: village|forest|school|house|city|garden|street, with_objects? (default true)}
set_environment {type, sky_top?, sky_bottom?, background_color?, ground_color?, ground_visible?, fog?{enabled?,color?,near?,far?}}
set_lighting    {type, ambient? 0-3, sun_intensity? 0-5, sun_color?, sun_azimuth_deg?, sun_elevation_deg? 5-90, shadows?}
set_look        {type, preset? cartoon|realistic (one click look: realistic = PBR materials, soft sky light, filmic tone mapping, no ink line, low warm sun; applied first, the other fields then override it),
                 style? cartoon|realistic, exposure? 0.3-3, reflections? 0-3 (strength of the sky light), contrast? 0.5-1.8, saturation? 0-2, vignette? 0-1 (dark corners),
                 outline? (ink line around objects, on by default in cartoon), outline_color?, outline_thickness? 0.2-4 (1 = about 2 cm)}
                 Realistic look needs realistic models: the built-in props are simple shapes; imported GLB characters keep their own textures.
add_caption     {type, text, start, end}   (subtitle burned into the video for the active scene; Tamil is fine; seconds)
clear_captions  {type}   (removes every subtitle of the active scene)
set_caption_style {type, size? 2-12 (% of frame height), position? 10-95 (% from top, 76 = lower middle), color?, outline_color?, outline_width? 0-0.4, background_opacity? 0-1, bold?}   (applies to the whole project)
set_camera      {type, position[x,y,z], target[x,y,z], fov? 15-100}   (the scene's saved camera, used for rendering)
add_scene       {type, name?, duration? seconds}   (the new scene becomes active)
select_scene    {type, scene (name or id)}
set_scene       {type, name?, duration?}
set_keyframe    {type, object, channel: position|rotation_deg|scale, time, value[x,y,z], ease?: linear|ease|easeIn|easeOut|hold}
set_expression  {type, object, morph, time, value 0-1}   (morph target / blendshape that the model really has)
set_camera_key  {type, time, position, target, fov?}
add_animation_clip {type, object, clip (a built-in clip of that model), start, length?, loop?, speed?}
set_mouth       {type, object, time, viseme: REST|A|E|I|O|U|MBP|FV, amount? 0-1}   (lip sync key; REST closes the mouth)

Rules: you can only use models, clips and morphs that exist in the project (see get_studio_state). Animation = a few keyframes; the editor interpolates between them.
At most 200 commands per batch. The whole batch is applied as one undo step, or not at all if a command fails.`;
