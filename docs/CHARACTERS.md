# Characters: where to get them and what works

The app imports `.glb`, `.gltf` (single file) and `.vrm` (a normal glb with extra VRM data; the extra data is ignored).
Draco-compressed files are not supported yet: export without Draco.

## What each feature needs from a model

| Feature | Needs |
|---|---|
| Walk, run, wave (clips) | Animation clips inside the file (the Mixamo / Quaternius style models have them) |
| Expressions | Morph targets (blendshapes) |
| Lip sync, best | Mouth morph targets. Vowel shapes (A E I O U) are mapped automatically for Ready Player Me / Oculus visemes, ARKit blendshapes and VRoid (`Fcl_MTH_*`) names |
| Lip sync, fallback | A jaw bone, or the drawn mouth (works on any rigged model) |

## Free sources (check the licence of every model)

- **VRoid Studio** (free app) makes anime-style characters with a full face rig and exports `.vrm`. Read its terms for your use, then credit as required.
- **VRM sample avatars** by pixiv (see `samples/README.md`): licence is stored inside the file (`extensions.VRMC_vrm.meta`).
- **Quaternius, Kenney**: CC0 characters and props. Few have face morphs.
- **Mixamo**: free Adobe account. Characters and many clips. No mouth morphs.
- Keep YouTube in mind: CC0 and CC-BY are the safe licences. CC-BY needs a credit line.

## Known limits

- A VRM avatar has no walk or run clip. You can pose its bones by hand with keyframes and animate the face and mouth. Playing Mixamo clips on a VRM (retargeting) is not built.
- VRM "MToon" shading is not read. The avatar is shown with plain colors and textures; the ink outline gives the cartoon look.
