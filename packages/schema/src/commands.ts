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
  /* ---- scenes and project ---- */
  z.object({ type: z.literal('duplicate_scene'), scene: ref.optional() }),
  z.object({ type: z.literal('remove_scene'), scene: ref }),
  z.object({ type: z.literal('move_scene'), scene: ref, direction: z.enum(['earlier', 'later']) }),
  z.object({ type: z.literal('set_transition'), scene: ref.optional(), kind: z.enum(['cut', 'fade']), duration: num.min(0.2).max(4).optional() }),
  z.object({
    type: z.literal('set_project'),
    aspect: z.enum(['16:9', '9:16']).optional(),
    resolution: z.enum(['720p', '1080p']).optional(),
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional(),
  }),
  z.object({
    type: z.literal('set_background'),
    kind: z.enum(['sky', 'color', 'image']),
    color: color.optional(),
    /** Name of an imported image (see get_studio_state, textures). A 2:1 picture becomes a 360 panorama. */
    texture: ref.optional(),
  }),
  /* ---- objects and animation ---- */
  z.object({ type: z.literal('duplicate_object'), object: ref, name: ref.optional() }),
  z.object({
    type: z.literal('remove_keyframes'),
    object: ref,
    /** position | rotation_deg | scale | morph:NAME | bone:NAME | mouth. Leave out to clear every channel of the object. */
    channel: ref.optional(),
    from: time.optional(),
    to: time.optional(),
  }),
  z.object({ type: z.literal('remove_clip'), object: ref, clip: ref.optional(), start: time.optional() }),
  /* ---- characters ---- */
  z.object({
    type: z.literal('set_bone'),
    object: ref,
    bone: ref,
    rotation_deg: V3,
    /** With a time this is a keyframe, without it a fixed pose. */
    time: time.optional(),
  }),
  z.object({
    type: z.literal('set_character'),
    object: ref,
    /** Cartoon (cel) shading for every material of the model. */
    toon: z.boolean().optional(),
    hide_meshes: z.array(ref).max(100).optional(),
    show_meshes: z.array(ref).max(100).optional(),
    materials: z
      .array(z.object({ material: ref, color: color.optional(), toon: z.boolean().optional(), texture: ref.optional() }))
      .max(100)
      .optional(),
  }),
  z.object({ type: z.literal('set_texture'), object: ref, texture: ref, material: ref.optional() }),
  z.object({
    type: z.literal('set_lipsync_rig'),
    object: ref,
    mode: z.enum(['auto', 'none', 'morph', 'jaw', 'sprite']),
    jaw_bone: ref.optional(),
    sprite_bone: ref.optional(),
  }),
  z.object({ type: z.literal('generate_lipsync'), object: ref, sensitivity: num.min(0.05).max(1).optional() }),
  /* ---- audio (files are brought in with the import_files tool) ---- */
  z.object({ type: z.literal('add_audio_track'), kind: z.enum(['voice', 'music', 'sfx']), name: ref.optional() }),
  z.object({
    type: z.literal('place_audio'),
    asset: ref,
    kind: z.enum(['voice', 'music', 'sfx']).optional(),
    track: ref.optional(),
    start: time,
    length: z.number().positive().max(3600).optional(),
    volume: num.min(0).max(2).optional(),
    fade_in: num.min(0).max(60).optional(),
    fade_out: num.min(0).max(60).optional(),
  }),
  z.object({
    type: z.literal('set_audio_clip'),
    asset: ref,
    /** Start time of the clip to change, when the asset is placed more than once. */
    at: time.optional(),
    start: time.optional(),
    length: z.number().positive().max(3600).optional(),
    volume: num.min(0).max(2).optional(),
    fade_in: num.min(0).max(60).optional(),
    fade_out: num.min(0).max(60).optional(),
  }),
  z.object({ type: z.literal('remove_audio_clip'), asset: ref, at: time.optional() }),
  z.object({ type: z.literal('set_audio_track'), track: ref, volume: num.min(0).max(2).optional(), mute: z.boolean().optional() }),
  z.object({ type: z.literal('fit_scene_to_audio') }),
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
export const COMMAND_REFERENCE = `Tools: get_studio_state (read first), run_commands (these commands), take_screenshot, import_files (models, audio and images from this PC), project_action, library_action, export_video. Typical order: import_files, add_model/place_audio, run_commands to build and animate, take_screenshot to check, export_video.
Commands are JSON objects with a "type". Units: metres, seconds, degrees. Y is up. Colors are "#rrggbb".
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
duplicate_scene {type, scene? (default: the open one)}
remove_scene    {type, scene}   (asks the user to allow it)
move_scene      {type, scene, direction: earlier|later}   (order in the final video)
set_transition  {type, scene?, kind: cut|fade, duration? 0.2-4}   (what happens after this scene)
set_project     {type, aspect? 16:9|9:16, resolution? 720p|1080p, fps? 24|30|60}
set_background  {type, kind: sky|color|image, color? (for color), texture? (name of an imported image, for image)}
duplicate_object {type, object, name?}
remove_keyframes {type, object, channel? (position|rotation_deg|scale|morph:NAME|bone:NAME|mouth; omit = all), from?, to?}   (asks the user to allow it)
remove_clip     {type, object, clip? (name), start?}   (asks the user to allow it)
set_bone        {type, object, bone, rotation_deg[x,y,z], time?}   (extra rotation on top of the rest pose; with time = keyframe, without = fixed pose. Bone names are in get_studio_state)
set_character   {type, object, toon? (cartoon shading for the whole model), hide_meshes?[names], show_meshes?[names], materials?[{material, color?, toon?, texture?}]}
set_texture     {type, object, texture (imported image name), material? (default: all materials)}
set_lipsync_rig {type, object, mode: auto|none|morph|jaw|sprite, jaw_bone?, sprite_bone?}   (auto picks blendshapes, then jaw bone, then a drawn mouth)
generate_lipsync {type, object, sensitivity? 0.05-1}   (starter mouth keys from the voice clips of the scene; the user can fix them)
add_audio_track {type, kind: voice|music|sfx, name?}
place_audio     {type, asset (imported audio name), kind? voice|music|sfx (default voice), track? (name), start, length?, volume? 0-2, fade_in?, fade_out?}
set_audio_clip  {type, asset, at? (start of the clip to change), start?, length?, volume?, fade_in?, fade_out?}
remove_audio_clip {type, asset, at?}   (asks the user to allow it)
set_audio_track {type, track (name), volume? 0-2, mute?}
fit_scene_to_audio {type}   (scene length = end of the last audio clip)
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
