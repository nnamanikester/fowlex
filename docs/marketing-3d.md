# The marketing site's 3D

How the 3D on fowlex.com is made: the tools, set up once, the pipeline every asset goes through,
and the budgets it must fit. Phase 9 of the platform plan (9.6–9.16). Every asset under
`public/3d` is listed with its source and licence in [`public/3d/CREDITS.md`](../public/3d/CREDITS.md).

We make our own assets with free tools, in one look (stylised low-poly, one palette texture, lighting
baked in; 9.7), so the site loads fast on a mid-range Android on mobile data.

## Set up (once per machine)

### Blender and the Blender MCP

1. Install [Blender](https://www.blender.org/download/) (free; 4.2 or newer, tested on 5.3) and
   [`uv`](https://docs.astral.sh/uv/) (`brew install uv`).
2. Add the MCP server to Claude Code: `claude mcp add blender -- uvx mcp-for-blender`.
3. Install its add-on: `uvx mcp-for-blender install-addon`, then in Blender, Edit → Preferences →
   Add-ons, enable **Blender MCP**, and in the 3D view's sidebar (N) → BlenderMCP, **Connect**.
4. **Turn telemetry off.** The add-on can send prompts, code, screenshots and scene data to its
   makers. In the add-on's preferences untick data collection, or ask Claude to call the
   `disable_telemetry` tool. Check it: `get_addon_status` reports `"telemetry_consent": false`.
5. Check it answers: ask Claude for `get_addon_status` (Blender's version, the add-on matching the
   server) and to build something small and `look` at it.

Its socket listens on localhost with no password: only run it on your own machine, and close Blender
when you're done. Poly Haven (CC0 skies, textures and models) can be switched on in the add-on's
panel with no key. Leave the paid generators (Hyper3D, Tripo, Meshy, Hunyuan3D) and cloud rendering
off.

### Hugging Face (TRELLIS)

TRELLIS (MIT) turns one image into a textured 3D model. Use it for awkward props (feeders,
drinkers, feed bags, the pickup), never for the world or the birds. Two Spaces run it on shared
ZeroGPU:

- [`microsoft/TRELLIS.2`](https://huggingface.co/spaces/microsoft/TRELLIS.2), the newer model. It
  asks for 6 minutes of GPU a model, which only Hugging Face PRO allows ($9 a month, tasks up to 40
  minutes): a free account, signed in or not, is refused with "The requested GPU duration (360s) is
  larger than the maximum allowed".
- [`trellis-community/TRELLIS`](https://huggingface.co/spaces/trellis-community/TRELLIS), TRELLIS v1
  (the same MIT licence). It runs on a free account's daily quota, and is what we use until we have
  PRO. Its models are good enough for props once reduced (the first feeder took about a minute).

1. Make a free Hugging Face account and a **read** token (Settings → Access Tokens).
2. Sign in once: `hf auth login`. It prints a code to enter at https://hf.co/oauth/device within 5
   minutes, so run it in a terminal where you can see the output.
3. Neither Space has a working MCP endpoint, so call it with `gradio_client` from a throwaway
   virtualenv (keep it out of the repo):

   ```sh
   python3 -m venv ~/.venvs/trellis && ~/.venvs/trellis/bin/pip install gradio_client
   ```

   ```python
   import pathlib, shutil
   from gradio_client import Client, handle_file

   token = (pathlib.Path.home() / ".cache/huggingface/token").read_text().strip()
   img_in = handle_file("concept.png")

   # TRELLIS v1 (free account)
   c = Client("trellis-community/TRELLIS", token=token)
   c.predict(api_name="/start_session")
   img = c.predict(img_in, api_name="/preprocess_image")  # removes the background
   # image, multi-images, seed, ss guidance, ss steps, slat guidance, slat steps, algo, simplify, texture
   _, _, glb = c.predict(handle_file(img), [], 42, 7.5, 12, 3.0, 12, "stochastic", 0.95, 1024,
                         api_name="/generate_and_extract_glb")
   shutil.copy(glb, "raw.glb")

   # TRELLIS.2 (PRO)
   c = Client("microsoft/TRELLIS.2", token=token)
   c.predict(api_name="/start_session")
   img = c.predict(img_in, api_name="/preprocess_image")
   glb = c.predict(handle_file(img), 42, "1024",  # seed, resolution (512 | 1024 | 1536)
                   decimation_target=100000, texture_size=1024, api_name="/generate_glb")
   ```

   The input is one object on a plain background, three-quarter view, whole object in frame.

### Recraft

Already connected to Claude, on Fowlex's paid plan (Basic). Concept art, the style board (9.7),
seamless textures (zinc, litter, red earth) and vector posters for the light version (9.14). The plan
also includes external models such as Nano Banana, through the same `generate_image` tool.

- **The style:** "Fowlex low-poly farm (V4)", a private Recraft V4 style (id
  `3b8f8a30-f1c4-435b-9d70-589fbe9ac0bc`) made from four approved concept frames (the house inside,
  the birds, the hero egg, the pickup). Pass it as `input_style_id` with Recraft V4.1 raster, so new
  frames match the board. External models don't take custom styles: start their prompts with the
  style sentence under Art direction instead.
- Inputs: our own renders and Recraft frames, and the Pexels photos in the reference folder (Pexels
  License). Never the `reference-only/` photos (Nigerian sellers' listings): those are for looking at
  while modelling, never an input, a texture or published.
- List every Recraft image in `CREDITS.md`.

### Free model libraries (CC0)

- [Kenney Nature Kit](https://kenney.nl/assets/nature-kit): trees, fences, rocks.
- [Quaternius](https://quaternius.com/) chickens and chicks, also on [Poly Pizza](https://poly.pizza/)
  (check each model is by Quaternius and marked CC0; Poly Pizza also hosts CC-BY models, which need
  credit on the site).
- [Poly Haven](https://polyhaven.com/): skies (HDRIs) and textures.

CC0 needs no credit, but every asset still goes in `CREDITS.md` with its page.

### Compression tools

- `gltf-transform` is a dev dependency: `npx gltf-transform ...`.
- KTX2 textures need KTX-Software's `ktx` on the `PATH` (4.3 or newer): install the `.pkg` for your
  Mac from [KTX-Software's releases](https://github.com/KhronosGroup/KTX-Software/releases) (it isn't
  on Homebrew), then `ktx --version`.
- `npx gltfjsx model.glb --transform --types` (9.10) turns a GLB into a typed React Three Fiber
  component.

### Avoid

- **Tripo's free tier**: Tripo keeps the rights to what it makes.
- **Meshy free**: needs a credit to export, and gives no textures.
- **Hunyuan3D**: works, but its licence excludes the EU, the UK and South Korea. Prefer TRELLIS.2.
- TripoSR and SPAR3D: broken today.
- Any model or texture without a clear licence, and CC-BY-NC or "editorial only" assets: the site is
  commercial.

## The pipeline: concept to the browser

Every asset goes through the same steps. Blender is driven by Claude through the MCP; `look` renders
the work so it can be checked at each step.

1. **Concept.** A Recraft image on the style board's palette (9.7): a prop alone on white for
   TRELLIS.2, or front and side views to model from.
2. **Model.** In this order of preference: a CC0 library model, modelled in Blender, or TRELLIS.2 for
   an awkward prop. Real-world scale, 1 unit = 1 metre, standing on the ground at the origin, +Y up in
   glTF (Blender's +Z up converts on export).
3. **Reduce.** TRELLIS.2 models arrive dense (100k+ triangles): Decimate (collapse) in Blender to the
   budget, then clean up (merge by distance, recalculate normals, flat or auto-smooth shading to the
   look). Check the silhouette with `look`.
4. **Palette.** UV everything onto the shared palette atlas (16–32 colours, 1024², 9.7), so the whole
   world uses one material. A TRELLIS texture is baked down to the palette or replaced by it.
5. **Rig** (birds only). 6–10 bones (body, neck, head, two legs, two wings), weights painted, the
   clips (idle, peck, walk) as NLA actions named for what they are.
6. **Bake.** Light baked in Cycles, so the browser draws no real lights or shadows (day to night is a
   tint): into vertex colours on every object, and into a 1024² lightmap on the ground's second UV
   set, where the shadows of houses and trees fall. Bake neutral daylight, then lift it (light =
   0.3 + 0.7 × baked) so the inside of a house is never black. `scripts/3d/blender/bake.py` does
   all of it. Animations are baked to keyframes on export.
7. **Export.** glTF 2.0, **GLB**, the active scene only, +Y up, apply modifiers, the active colour
   attribute as `COLOR_0`, no cameras or lights; animations on (birds) with "Group by NLA track".
   `scripts/3d/blender/export.py` does it for a baked kit. Name the file for what it is (`farm.glb`,
   `birds.glb`).
8. **Prepare and compress.** For a baked asset, in this order:

   ```sh
   yarn 3d:prepare raw.glb prepared.glb       # unlit materials, no normals (src/lib/3d/baked.ts)
   npx gltf-transform etc1s prepared.glb tex.glb
   npx gltf-transform optimize tex.glb public/3d/farm.glb --compress meshopt --texture-compress false \
     --simplify false --flatten false --join false --instance false --palette false \
     --prune-solid-textures false
   ```

   Baked assets are drawn unlit, so their normals are dead weight. ETC1S for every texture, the
   lightmap too (`--texture-compress ktx2` picks UASTC for the lightmap's slot: 513 KB instead of
   about 50 KB). Textures before meshopt: `etc1s` after `optimize` writes the geometry back
   uncompressed. Keep the scene's names and parts (`--flatten`, `--join`, `--instance` and
   `--palette` false) so the site can move bays, and `--simplify false` when the model was already
   reduced in Blender. A prop needs no more than 512² (the 9.6 feeder at 1024² was over budget).
   three.js decodes meshopt with `MeshoptDecoder` and KTX2 with `KTX2Loader` and its Basis
   transcoder.

9. **Budget.** `yarn 3d:budget` (also in CI) fails when a GLB is over its size or triangle budget, or
   has none. Over budget: reduce in Blender, shrink the texture, or split the file.
10. **Credit.** Add the asset to `public/3d/CREDITS.md`: file, what it is, source (a link, or "made by
    Fowlex" with the tools), licence, and who or what made each step.
11. **Check.** Open it in the [three.js editor](https://threejs.org/editor/) or
    [gltf.report](https://gltf.report/): no missing textures, animations play.

## Budgets

Sizes are the GLB on disk after compression (KB = 1,024 bytes); triangles are what the scene draws
(an instanced mesh counts once per instance). They live in `src/lib/3d/budget.ts`, and
`scripts/3d/budget.mts` checks every GLB under `public/3d` against them.

| Section            | File(s)                   | Size     | Triangles | Textures                                  |
| ------------------ | ------------------------- | -------- | --------- | ----------------------------------------- |
| The farm (9.8)     | `farm.glb`                | ≤ 600 KB | ≤ 60,000  | one 1024² KTX2 atlas and one lightmap     |
| The birds (9.9)    | `birds.glb`               | ≤ 450 KB | ≤ 9,000   | the atlas; chick, grower, adult ≤ 3k each |
| The hero egg (9.9) | `egg.glb`                 | ≤ 150 KB | ≤ 6,000   | the atlas; shell pieces and a crack morph |
| Props              | `props/*.glb` (each)      | ≤ 300 KB | ≤ 10,000  | ≤ 1024², KTX2                             |
| Kit 2 together     | birds, egg and props      | ≤ 900 KB |           |                                           |
| The home page      | everything in `public/3d` | ≤ 1.5 MB |           | what the home page downloads in 3D (9.12) |
| The light version  | posters and sequence      | ≤ 1 MB   |           | the whole home page on slow 3G (9.14)     |

The light version isn't 3D and isn't checked by this script; Lighthouse CI holds it (9.16). A new
kind of file gets its budget in `BUDGETS` first, or the check fails.

## Art direction (9.7)

One look for the whole site, before any modelling. Everything for it is in `design/site/`.

### The look

**Stylised low-poly, flat-shaded, one palette texture, lighting baked in**, as Messenger and Canadian
Dairy Farm Discovery do: cheap on a mid-range Android, ages well, forgiving of hand and AI modelling.
Calm and grown-up: real proportions, no cartoon faces or bounce.

Unmistakably a Nigerian poultry farm: long open-sided deep-litter houses with corrugated zinc roofs
(rust in patches), low hollow-block walls with wire mesh above, blue tarpaulin curtains rolled under
the eaves, timber posts, red laterite earth, savanna trees, red tube feeders and bell drinkers, paper
trays and plastic crates of 30 eggs, plain 25 kg woven feed bags (never a real brand), white broilers
and brown layers, a block office and store, a green steel gate, a generic teal pickup (never a real
make). Never red barns, snow, pasture or green fields.

The style sentence (the V4 style carries it; prompts for external models start with it):

> Stylised low-poly 3D diorama render, flat-shaded facets, soft baked lighting, calm grown-up mood,
> limited palette (laterite red-orange, zinc grey, hollow-block grey, savanna green, charcoal, comb
> red, cream, teal).

### The palette

32 colours in one 1024² atlas, 8 × 4 cells of 128 × 256 (`design/site/palette.png`, made by
`yarn 3d:palette` from `src/lib/3d/palette.ts`). It starts from Fowlex's brand (charcoal `#0e212a`,
comb red `#ba2234`, cream `#fbf6ee`, the app's teal `#3a7a92`) and adds the farm: laterite, litter and
feed, savanna, zinc and block, birds, eggs and bags, and light. Comb red is the feeders and drinkers,
so the brand is in every house.

Every face of every asset is UV-mapped to the centre of one cell (`uvOf("zinc")`), so the world is one
material and one texture, and colours stay put when the texture is downsized. The palette is
**locked**: a new colour goes at the end (there is no room left in 8 × 4; a 33rd means a bigger grid);
never change or reorder one, or every asset changes colour.

### Light and time of day

Lighting is baked into a lightmap (9.8); time of day is a tint over it and a sky colour, not new
lights. The four moods, as the blockout renders them (`design/site/moods/`, sun in degrees above the
horizon):

| Mood        | Sun                 | Sky                  | Feel                                          |
| ----------- | ------------------- | -------------------- | --------------------------------------------- |
| Dawn        | 9°, `#f2b38a`       | haze `#c3d7df`       | long cool shadows, the earth dark             |
| Noon        | 72°, white          | `sky-noon` `#9cc7de` | short hard shadows, colours at their truest   |
| Golden hour | 11°, `#f0a052`      | dust `#e3a877`       | warm, the gables lit, long shadows            |
| Night       | moonlight, very low | charcoal `#0e212a`   | the farm's lamps (`lamp` `#ffd27a`) the light |

### The style board

`design/site/style-board.webp`: six Recraft concept frames (the house inside, the birds at real
scale, the hero egg, eggs in trays and crates, the feed store, the pickup), the four moods and the
palette. The concept frames set the look of each kind of thing; the blockout sets the farm's layout
and the palette. Where they disagree, the palette wins: the concepts drift (the egg frame's red
brick wall, the birds' grey legs) and are fixed in modelling.

### The storyboard

`design/site/storyboard.webp`. Each scene is pinned for at most 1.5 screens and ends on a real
product screen.

| #   | Scene (step)                    | What happens                                                                                             | Ends on                                           |
| --- | ------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | An egg in morning light (9.11)  | One brown egg on litter; the shell breaks in clean pieces and a chick steps out                          | (continues into 2)                                |
| 2   | Day 1 to day 42 (9.11)          | The camera pulls back as the flock grows; birds alive, average weight, feed used and mortality in HTML   | Batch page (Batches → a batch), then "Start free" |
| 3   | Dawn: feed and water (9.12)     | The hand fills feeders and checks drinkers; the day's log fills in on a phone                            | Daily log                                         |
| 4   | Noon: the health check (9.12)   | Birds checked, deaths recorded, a vaccine due tomorrow                                                   | Daily log, with the vaccine reminder on Overview  |
| 5   | Afternoon: eggs (9.12)          | Layers' eggs roll into trays of 30; the crate count ticks up                                             | Daily log: eggs collected                         |
| 6   | Golden hour: the sale (9.12)    | The pickup loads trays and crates; a sale and its invoice                                                | Sell now (Sales) and the invoice                  |
| 7   | Night: the day's numbers (9.12) | The farm's lamps on                                                                                      | Overview and Reports: today's profit              |
| 8   | Feed (9.13)                     | Bags into the store, a stock gauge, grain flowing to the feeders as the number drops                     | Stock (Inventory): feed on hand and days left     |
| 9   | Money (9.13)                    | Invoice out, paid by transfer, the naira lands in the wallet with the fees shown, a payout to a supplier | Wallet, with the charge summary                   |
| 10  | Farms and houses (9.13)         | Bays snap into houses, houses into farms                                                                 | Settings → Farms and Houses                       |

### The blockout

`scripts/3d/blender/farm-blockout.py` builds the farm in Blender from boxes, coloured only from the
atlas (about 16k faces, before any budget), and `moods.py` lights it. It fixes the layout for 9.8:
two 36 × 9 m houses 14 m apart, ridge 4.1 m, eaves 2.6 m, a 0.9 m block wall, posts every 3 m; the
office and store by the gate; the pickup on the yard. Gaps with no reference (the gable end, the
pickup, the birds' scale, the pot brooder, egg buckets) are modelled from general knowledge.

## The farm kit (9.8)

`public/3d/farm.glb`: 441 KB and 33,544 triangles (budget 600 KB and 60,000), one 1024² palette atlas
and one 1024² lightmap, both ETC1S KTX2. Renders in `design/site/kit-farm/`.

**Built** by `scripts/3d/blender/farm-kit.py`, baked by `bake.py` and exported by `export.py`, then
prepared and compressed (step 8). Every part is modelled by Fowlex in Blender through the Blender MCP;
nothing comes from a library. The layout is the 9.7 blockout's.

**What's in it**, by node name:

| Node                                     | What it is                                                                                                                                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HouseA_Bay00`–`11`, `HouseB_Bay00`–`11` | 3 m bays: litter floor, block wall and mesh both sides, a post, rolled tarpaulin, roof with ribs and rust, rafters, three tube feeders and bell drinkers. House A's last two bays have a curtain let down. |
| `HouseA_GableWest`/`East`, `HouseB_…`    | The gable ends: block wall to the ridge, mesh vents, the door on the west end, the roof's overhang.                                                                                                        |
| `Ground`                                 | 160 × 160 m, a 40 × 40 patchwork of laterite, dust and dry grass; the lightmap's surface.                                                                                                                  |
| `Road`                                   | The road past the gate and the yard track.                                                                                                                                                                 |
| `Office`, `Store`                        | Block, zinc and veranda; the store with 25 kg bags (cream, a green band) on a pallet.                                                                                                                      |
| `Boundary`                               | The block wall with pillars every 3 m, and the green steel gate.                                                                                                                                           |
| `Trees`                                  | Savanna trees and shrubs.                                                                                                                                                                                  |

The birds, eggs, crates and the pickup are kit 2 (9.9).

**On the site (9.10).** Load with `GLTFLoader`, `MeshoptDecoder` and `KTX2Loader`. Every material is
unlit (`KHR_materials_unlit`, so `MeshBasicMaterial`) with `vertexColors` (the baked light). The
ground's material carries the lightmap as its occlusion texture on `uv1`: move it to `lightMap` (and
clear `aoMap`). Time of day is one colour multiplied over everything (`material.color`), as the
renders show: dawn about `#ebdbdb`, golden hour `#ffc78c`, night `#4d6194`, with the sky colours in
"Light and time of day". A house builds by bringing its bays in, in order, then its gables; the ground
under a house is baked in the house's shadow, so bring the bays in quickly or fade the footprint.

## Kit 2: the birds, the hero egg and props (9.9)

All of it modelled by Fowlex in Blender through the Blender MCP, on the palette, light baked into
vertex colours (no lightmap: these move) and lifted like the farm's. Together 286 KB of its 900 KB.
Renders in `design/site/kit-birds-egg/`.

| File                  | What it is                                                                                      | Size, triangles |
| --------------------- | ----------------------------------------------------------------------------------------------- | --------------- |
| `birds.glb`           | `ChickRig`, `GrowerRig`, `BroilerRig`, `LayerRig`: chick, grower and white broiler, brown layer | 102 KB, 1,794   |
| `egg.glb`             | The hero egg (6 cm) and the chick that hatches from it                                          | 39 KB, 1,002    |
| `props/egg-tray.glb`  | A paper pulp tray of 30 brown eggs (30 cm square)                                               | 35 KB, 1,692    |
| `props/egg-crate.glb` | A green plastic tray of 30                                                                      | 39 KB, 1,740    |
| `props/feed-bag.glb`  | A 25 kg woven feed bag, cream with a green band, no brand                                       | 17 KB, 228      |
| `props/feeder.glb`    | A red tube feeder on its hanger                                                                 | 17 KB, 320      |
| `props/drinker.glb`   | A red bell drinker on its cord                                                                  | 17 KB, 188      |
| `props/pickup.glb`    | A generic teal single-cab pickup, no badges or make                                             | 21 KB, 552      |

**The birds.** Each is a skinned mesh on a 9-bone rig (`Root`, `Body`, `Neck`, `Head`, `Tail`,
`Wing.L`/`R`, `Leg.L`/`R`; the chick has no tail or comb), at real size: an adult broiler stands
about 0.4 m. Three clips at 24 fps: `Idle` (2 s, a loop: breathing, head turns, tail), `Peck` (1 s:
forward and down into the litter, and up), `Walk` (1 s, a loop: legs, a bob, the head forward and
back). Each clip holds all four rigs' tracks under the same bone names, so it plays on whichever rig
it's given (`mixer = new AnimationMixer(broilerRig)`). For a flock, clone a rig with
`SkeletonUtils.clone` and offset each one's clip time so they don't move as one.

**The egg.** `Egg` (the root) holds `EggCup`, `EggShard0`–`2` (the top, which sits on the cup and
looks whole until it breaks), `EggCrack` (a dark zigzag; its `Crack` morph grows it from nothing to
the whole line) and `EggChick`. One clip, `Hatch` (3 s, play once): the egg wobbles while the crack
grows (to 1.2 s), the shards lift, tip out and land beside the cup (1.25–1.9 s), and the chick,
curled small inside, rises with a soft squash and stretch and stands in the cup (to 3 s). Scale the
root up for the hero shot. Animated meshes sit in unnamed child nodes of their named nodes; the
`Crack` weights target `EggCrack`'s mesh.

**Made by** `scripts/3d/blender/birds.py`, `egg.py` (after `birds.py`: it copies the chick) and
`props.py`, baked by `bake-objects.py` and exported by `export-animated.py` (the props one file each,
centred), then step 8. Bake the birds in rest pose (the script does), the egg's shell at frame 1 and
its chick at frame 72, standing in the open: baked inside the closed shell it comes out dark.

**Not from TRELLIS.** Its models bring their own textures, which would break the one palette, so the
props are modelled on it instead (the 9.6 feeder stays the budget check's fixture).

## Look development (9.9b)

The kits are judged as the site will show them, on the real web stack, not in flat Blender previews.

**The workbench:** `/dev/look-dev` (in development and previews; 404 in production, never indexed).
React Three Fiber v9 and drei, with the production loaders (`src/lib/3d/loaders.ts`: meshopt, and KTX2
through the Basis transcoder served from `public/3d/basis`). It shows the farm, a flock of broilers in
house A, the pickup and props; pick the time of day and the shot, and it shows the frame rate. For
screenshots: `?mood=dawn|noon|golden|night&shot=hero|inside&flock=60&chrome=0`.

**The recipe** (`src/lib/3d/look.ts`, exact values for each time of day): AgX tone mapping (through
postprocessing; the renderer itself does none), one warm key light with PCSS soft shadows (4096² map
over the compound), a hemisphere fill (sky colour over the red earth's bounce), the bake kept as
ambient occlusion (`src/lib/3d/materials.ts`), distance fog in the haze colour, bloom on highlights only,
a light grade (saturation, contrast, vignette) and SMAA. Golden hour: the sun `#ffc07a` at 3.4, 13° up,
from −150° so it rakes the long side the camera sees; fog `#eebd8c` from 110 to 360 m.

**The sky:** a dome that rises from the horizon colour to the top colour within 16° of the horizon, a
band of haze along the horizon in the fog's colour, and the sun's disc, a glow round it and the sky
warming toward it (none of that at night but a faint moon glow).

**Grounding:** every mesh casts and takes the key light's shadows (trees too), and one contact-shadow
pass under the whole compound, rendered once after the models load, darkens the ground where walls,
trees, the pickup and props stand on it.

**Cameras:** each shot has a desktop framing and a phone framing of its own (`src/lib/3d/shots.ts`),
chosen by the canvas's shape (narrower than 0.8 wide ÷ tall is a phone). On a phone the subject fills
the frame and the horizon sits in the top third (`horizonAt` checks it).

**Frame rate:** the workbench reports it (`window.__lookdev.fps`). Today's kits: 60 fps at 1440 × 900,
and 60 fps at 390 × 844 (dpr 3) under Chrome's 4× CPU slowdown, on an Apple-silicon GPU; a real
mid-range phone's GPU is slower, which 9.10's levels handle.

**Security:** the 3D pages only (the marketing host and `/dev/look-dev`) get a content security policy
with `'wasm-unsafe-eval'` (the transcoder's WebAssembly) and `blob:` in `connect-src` (textures the GLTF
loader unpacks); the app and the console keep the stricter one (`headerRules`,
`src/lib/security/headers.ts`). `/3d/` files skip the sign-in proxy: they're public.

**Compared with the references** (our golden-hour hero beside Canadian Dairy Farm Discovery,
Messenger and Explore Primland, at the same size; the sheet is kept outside the repo because those
frames are other studios' work). The light and mood hold up. The gaps, for the detail pass:

1. Density and life: the references are full (trees, fields, vehicles, animals, birds in the sky);
   ours is two houses on open ground.
2. The ground: flat colour and blotches, where theirs has bands, paths, crops and soft gradients.
3. Materials: hard grey boxes with no bevels, gradients or wear; the roof squares read as mistakes.
4. Palette in this light: our ground runs dark and heavy; theirs are lighter with more greens.
5. Motion and atmosphere: no birds in the sky, dust, clouds or particles yet.

Before and after frames are in `design/site/look-dev/`.

## First run (9.6)

- The Blender MCP answered: a low-poly egg on a straw patch (a 12×8 sphere, a disc and 70 straws,
  517 faces), modelled and rendered through the MCP in Blender 5.3 with EEVEE. Telemetry off.
- A test prop: a hanging tube feeder. Concept from Recraft; TRELLIS.2 was refused on a free account
  (above), so TRELLIS v1 made it: 10,256 triangles, 1.4 MB. In Blender: scaled to 50 cm, stood on
  the ground, decimated (collapse, 0.4) to 4,100 triangles, merged by distance. Compressed with
  meshopt and KTX2 (ETC1S). With a 1024² texture it came to 300.1 KB and failed `yarn 3d:budget`;
  at 512² it is 186 KB and 4,100 triangles, with no validation errors. It is a toolkit test, not
  art-directed, so it isn't served: it lives at `src/lib/3d/fixtures/feeder.glb`, where the budget
  check's tests read it as a real compressed GLB. The 9.9 feeder replaces it on the site.
