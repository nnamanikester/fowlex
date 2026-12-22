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
- No KTX2. Its Basis transcoder builds functions from strings at run time (embind's `new Function`),
  which the site's content security policy refuses (no `'unsafe-eval'`, by design), so a KTX2 model
  never finishes loading in production (development allows it, which hid this until 9.11 shipped).
  Textures are PNG (the palette, exact and lossless) or WebP (a lightmap); `loaders.test.ts` fails
  on any GLB that uses another format or an extension the site doesn't load.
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
6. **Bake.** In Cycles. For a lit asset (the farm, since 9.9b): ambient occlusion only, into vertex
   colours and, for the ground, a 1024² lightmap on its second UV set; the site's key light and sky do
   the rest (`scripts/3d/blender/bake.py`). For a baked, unlit asset (kit 2 until its passes): neutral
   daylight into vertex colours, lifted so nothing is black (`bake-objects.py`). Animations are baked
   to keyframes on export.
7. **Export.** glTF 2.0, **GLB**, the active scene only, +Y up, apply modifiers, the active colour
   attribute as `COLOR_0`, no cameras or lights; animations on (birds) with "Group by NLA track".
   `scripts/3d/blender/export.py` does it for a baked kit. Name the file for what it is (`farm.glb`,
   `birds.glb`).
8. **Prepare and compress.** For a baked asset, in this order:

   ```sh
   yarn 3d:prepare raw.glb prepared.glb       # unlit materials, no normals (src/lib/3d/baked.ts)
   npx gltf-transform optimize prepared.glb public/3d/farm.glb --compress meshopt --texture-compress false \
     --simplify false --flatten false --join false --instance false --palette false \
     --prune-solid-textures false
   ```

   Baked assets are drawn unlit, so their normals are dead weight. Textures stay as Blender wrote
   them: the palette a PNG (24 KB, exact); a lightmap goes to WebP first
   (`npx gltf-transform webp prepared.glb prepared.glb --slots occlusionTexture --quality 88`, about
   22 KB). Keep the scene's names and parts (`--flatten`, `--join`, `--instance` and `--palette`
   false) so the site can move bays, and `--simplify false` when the model was already reduced in
   Blender. three.js decodes meshopt with `MeshoptDecoder`; the browser decodes PNG and WebP itself.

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

| Section            | File(s)                   | Size     | Triangles | Textures                                           |
| ------------------ | ------------------------- | -------- | --------- | -------------------------------------------------- |
| The farm (9.8)     | `farm.glb`                | ≤ 600 KB | ≤ 60,000  | the 1024² palette (PNG) and one lightmap (WebP)    |
| The birds (9.9)    | `birds.glb`               | ≤ 450 KB | ≤ 9,000   | the atlas; chick, grower, adult ≤ 3k each          |
| The hero egg (9.9) | `egg.glb`                 | ≤ 150 KB | ≤ 6,000   | vertex colours; shell pieces and a crack attribute |
| Props              | `props/*.glb` (each)      | ≤ 300 KB | ≤ 10,000  | ≤ 1024², PNG or WebP                               |
| Kit 2 together     | birds, egg and props      | ≤ 900 KB |           |                                                    |
| The home page      | everything in `public/3d` | ≤ 1.5 MB |           | what the home page downloads in 3D (9.12)          |
| The light version  | posters and sequence      | ≤ 1 MB   |           | the whole home page on slow 3G (9.14)              |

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

## The farm kit (9.8, detail pass 9.9b)

`public/3d/farm.glb`: 527 KB and 44,472 triangles (budget 600 KB and 60,000), one 1024² palette atlas
and one 1024² ambient-occlusion lightmap (the palette PNG, the lightmap WebP). Renders on the look-dev page, every mood and
the yard and inside shots, in `design/site/look-dev/farm-*.webp` (the 9.8 flat previews are in
`design/site/kit-farm/`).

**Rebuild it** in Blender (5.3) through the Blender MCP, in this order: `scripts/3d/blender/farm-kit.py`
(with `ATLAS_PATH` set), `bake.py` (`BAKE_SAMPLES = 48; AO_DISTANCE = 1.5; FLOOR = 0.3;
LIGHTMAP_PATH = …`), `export.py` (`GLB_PATH = …`), then compress (step 8, but no `yarn 3d:prepare`: the
farm is lit now) with `--instance true --instance-min 30`, so the scatter becomes GPU instances while
bays and trees stay their own nodes.

**Lit, not unlit.** Since 9.9b the farm is lit by the site's real key light and sky (see Look
development): it keeps its normals (weighted, so bevels catch the light), and only ambient occlusion is
baked: into vertex colours (`COLOR_0`) and into the ground's lightmap (its occlusion texture, `uv1`).
Kit 2 is still baked and unlit until its own passes.

**The detail rules:**

- **Bevels:** 1.5 cm, one segment, by angle (35°), weighted normals, on the forms you see (walls,
  coping, ridge, slabs, buildings, props); never on wire, ribs, streaks, posts or fittings, which are
  flat strips or plain boxes. Strips are one-sided: the palette material is double-sided in glTF.
- **Gradients and wear:** occlusion never below 0.3 (the fill still reaches into a house); a dust grade
  darkens everything within 0.8 m of the ground toward its foot; block courses every 22.5 cm on block
  walls; a darker plinth on gables and the office; rust streaks running down the roof; dust along the
  eaves; translucent skylight sheets (their own material, alpha 0.55) instead of orange squares.
- **Ground:** a 60 × 60 grid jittered so its cells read as earth, gentle roll (8 cm inside the wall,
  up to a metre beyond), laterite and lighter earth inside, dry grass with green and bare patches
  outside; the road, footpaths and the pickup's tyre tracks as ribbons (their own object, never
  occluded); glassy puddles where the drinkers drain (their own material).
- **Scatter:** stones, darker stones, grass tufts and fallen leaves, instanced (one mesh each), denser
  beyond the wall and kept off the houses.
- **Sharing:** bays come in four variants (plain, skylight, curtain part-way, curtain down) and trees in
  four, each built once and linked to every bay or spot that uses it: the file holds 37 meshes for 782
  objects.

**What's in it**, by node name:

| Node                                                                       | What it is                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HouseA_Bay00`–`11`, `HouseB_Bay00`–`11`                                   | 3 m bays: litter in patches, block wall with courses and coping, flat wire mesh, a post, the tarpaulin rolled or let down, the roof with ribs, rust and dust, skylights on every third, rafters, two tube feeders (pans 35 cm across) hung on lines, three nipple drinker lines, a bulb on its wire. |
| `HouseA_GableWest`/`East`, `HouseB_…`                                      | Gable ends: block to the ridge with courses and a darker plinth, vents, the door (west), the roof overhang.                                                                                                                                                                                          |
| `HouseA_Apron`, `HouseB_Apron`                                             | The concrete slab round each house's base.                                                                                                                                                                                                                                                           |
| `Ground`, `Paths`, `Puddles`                                               | The ground; the road, footpaths and tyre tracks; the puddles.                                                                                                                                                                                                                                        |
| `Scatter_*`                                                                | Stones, darker stones, grass tufts and leaves (GPU instances).                                                                                                                                                                                                                                       |
| `Office`, `Store`, `Boundary`                                              | The office with its veranda and barred windows, the block store, the wall with pillars, courses and the green gate.                                                                                                                                                                                  |
| `Tree00`–`34`, `ShadeTree`                                                 | Savanna trees, and the big shade tree by the office.                                                                                                                                                                                                                                                 |
| `FeedBags`, `FeedBags2`                                                    | 25 kg woven bags on pallets by the store (cream with a green band: an invented mark, never a brand).                                                                                                                                                                                                 |
| `GeneratorShed`, `WaterTank`                                               | A generator under a zinc shed; a black 2,000-litre tank on a steel stand.                                                                                                                                                                                                                            |
| `Wheelbarrow`, `FootbathA`/`B`, `EggCrates`, `WashingLine`, `PlasticChair` | The farm's small things: a barrow, footbaths at the doors, crates of eggs, a washing line, a white monobloc chair under the shade tree.                                                                                                                                                              |

The birds, the egg and the props are kit 2 (9.9, and parts C–E of 9.9b).

**On the site (9.10).** Load with `GLTFLoader` and `MeshoptDecoder` (`src/lib/3d/loaders.ts`).
Materials are standard and lit; `vertexColors` carry the occlusion; the ground's occlusion texture on
`uv1` is its `aoMap`. Light it with the look recipe (`src/lib/3d/look.ts`). A house builds by bringing
its bays in, in order, then its gables and apron.

## Kit 2: the birds, the hero egg and props (9.9)

All of it modelled by Fowlex in Blender through the Blender MCP, on the palette, light baked into
vertex colours (no lightmap: these move) and lifted like the farm's. Together 695 KB of its 900 KB.
Renders in `design/site/kit-birds-egg/` and `design/site/kit-props/`.

| File                  | What it is                                                                                        | Size, triangles |
| --------------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| `birds.glb`           | `ChickRig`, `GrowerRig`, `BroilerRig`, `LayerRig`: chick, grower and white broiler, brown layer   | 102 KB, 1,794   |
| `egg.glb`             | The hero egg (6 cm), its four cap pieces and the chick that hatches                               | 106 KB, 4,918   |
| `props/egg-tray.glb`  | A moulded paper pulp tray of 30 brown eggs (30 × 25 cm): round cups, cone posts between them      | 105 KB, 6,024   |
| `props/egg-crate.glb` | A green plastic tray of 30: square cups, flat ribs, a rim                                         | 94 KB, 6,024    |
| `props/feed-bag.glb`  | A 25 kg woven feed bag lying flat, plump, pinched to stitched ends, green bands, no brand         | 21 KB, 836      |
| `props/feeder.glb`    | A red tube feeder: pan with a curled lip, grill, feed, skirt, tube, domed lid, wire hanger        | 26 KB, 928      |
| `props/drinker.glb`   | A red bell drinker: rolled trough rim with water, the bell, ballast cap, valve, hook, cord        | 24 KB, 704      |
| `props/pickup.glb`    | A generic teal single-cab pickup, no badges or make: arches, glass, mirrors, grille, lathed tyres | 40 KB, 2,244    |

**The birds** (rebuilt in 9.9b, part C): one family. Bodies are soft forms (body, breast, rump,
neck, head, tail fan) fused by a voxel remesh and reduced to a few large facets; wings are shells
on the body's curve; combs and wattles have volume; eyes are small dark spheres with a highlight;
legs have three toes forward and one back. Each is a skinned mesh on a 9-bone rig (`Root`, `Body`,
`Neck`, `Head`, `Tail`, `Wing.L`/`R`, `Leg.L`/`R`) in three levels of detail on the same skeleton:
`Broiler_LOD0`–`2`, `Layer_…` (1,500 / 440 / 99 triangles) and `Chick_…` (1,000 / 292 / 87).
`GrowerRig` is the broiler's own meshes at 0.65 scale, so the family is one shape. Four clips at
24 fps with anticipation and easing: `Idle` (2 s, loop), `Peck` (1.25 s: a small rise, a strike
forward and down, a pause, back), `Walk` (1 s, loop) and `Flap` (1.5 s: a crouch, two beats, a
fold). Each clip carries every rig's tracks under the same bone names; `clipFor` keeps one rig's.

The birds carry no texture: each corner's whole colour (its palette swatch × the feathers'
gradient, warmer on the back and lighter on the breast × baked occlusion) is in `COLOR_0`, under a
plain white material, lit on the site. `birds.glb`: 279 KB and 7,496 triangles (budget 450 KB and
9,000).

**The flock** (`src/lib/3d/flock.ts`, `flock-driver.ts`): birds within 14 m of the camera are
skinned and animated from a pool of at most 48 (`TIERS`), each on its own clip, offset and pace;
within 32 m one instanced LOD1 mesh with a cheap peck-bob; beyond, one instanced LOD2 mesh, still.
Tiers are re-chosen every 0.3 s. Instanced rings use `restGeometry`, the mesh as its bones hold it
(never `skeleton.pose()`: compression folds a scale into the bind matrices). 200 birds in house A:
60 fps at 1440 × 900, and 55–60 fps at 390 × 844 under 4× CPU slowdown.

**Rebuild the birds** in Blender (5.3), headless or through the MCP: `scripts/3d/blender/birds.py`
(with `ATLAS_PATH`), `bake-birds.py` (`BAKE_SAMPLES = 64; FLOOR = 0.4`), `export-animated.py`
(`GLB_PATH = …; SKIP = ("Floor",); MATERIAL = "BirdColour"`), then compress with meshopt only
(no texture, no `yarn 3d:prepare`).

**The hero egg** (rebuilt in 9.9b, part D). A 6 cm brown egg: `EggCup` (the bottom, below a zigzag
ring at 62% of its height), `EggPiece0`–`3` (the cap, in four pieces that part along meridians) and
`EggChick` (birds.py's chick, skinned, with a `Blink` shape key). The shell is solid (0.7 mm, cream on
its inside and cut edges, the inner membrane) and cut exactly along the crack lines, with the egg's
own normals on its outside, so the pieces shade as one egg until they part. The cracks are thin
ribbons on the shell; each corner's `_CRACKT` says when it shows (0–1, spreading from the impact
point; −1 the outside, −2 the inside and cut edges).

One clip, `Hatch` (24 fps, 168 frames, 7 s), driven by progress, never played:

| Frames  | What happens                                                                                              |
| ------- | --------------------------------------------------------------------------------------------------------- |
| 6–47    | three wobbles, each stronger, and the cracks spread a third further with each                             |
| 48–62   | the chick pushes the cap up (still whole: the pieces move together), then shoves it off                   |
| 62–168  | the pieces fall under a rigid-body simulation, baked to keys: they bounce once and settle, never floating |
| 62–96   | the chick climbs onto the rim on the camera's right, then unfolds there to about the egg's height         |
| 96–112  | it hops down beside the egg                                                                               |
| 112–168 | it shakes (112–130), blinks (136, 151) and looks left, then right                                         |

The script checks every other frame that no chick vertex is inside the cup's wall or (before the
cap goes) above the ring outside the lifted cap, and prints any frame that clips (none today).

**On the site** (`src/lib/3d/hatch.ts`, `hatch-driver.ts`, `egg-shell.ts`): `hatchAt(progress)` maps
0–1 evenly onto the clip and gives the crack's reach (stepped with the wobbles: 0.34, 0.68, 1), whether
it has broken, and how much dust to show. 9.11 passes scroll progress; without it the egg plays an
idle loop (`loopProgress`: the hatch, two seconds on the chick, again). `HatchDriver` copies the
scene with `SkeletonUtils.clone` (a plain copy leaves the chick bound to the original's bones), holds
the clip at that time with `mixer.setTime`, and gives the shell its material: the loaded one plus, in
its shader, the cracks (a crack corner is discarded until the reach passes its `_CRACKT`), fine brown
speckles (a few cells of a 3D grid at 1,400 per metre, darkened by 35%), a wrap term that warms the
side away from the light (the shell colour × (1, 0.82, 0.62) × 0.35, growing toward the silhouette), and a warm fresnel rim (`#ffc78c` × 1.6, cubed) bright
enough to bloom, on the outside only: the cut edges sit side-on to the eye and would glow at every
seam. Dust: 70 soft points in a slanting beam over the egg, additive, never bright enough to bloom,
that drift in once the shell gives.

**Made by** `scripts/3d/blender/birds.py`, `egg.py` (after `birds.py`: it runs birds.py's helpers
for the chick) and `props.py`, baked by `bake-objects.py` and exported by `export-animated.py` (the
props one file each, centred), then step 8. The egg: run `egg.py`, then `bake-egg.py` (with
`BAKE_BIRDS` set to `bake-birds.py`'s path; it bakes at frame 1 with the chick in rest pose, and gives
the outside corners on each cut the colour of their neighbours, since occlusion at a cut is wrong),
then `export-animated.py` with `MATERIAL = ""` (keep each mesh's own material: `EggShell` and
`BirdColour`), then compress with `--resample false` as well: resampling thins the keys to a
tolerance that opens gaps between the pieces at this scale. Headless works:
`Blender -b --factory-startup --python <a runner that execs the three>`.

**The props** (detailed in 9.9b, part E), faceted like the birds: real silhouettes, not blocks. The
feeder and drinker are lathed profiles (a pan whose lip curls in, a trough with a rolled rim and
water, a bell, a domed lid); the trays are moulded height fields (pulp: round cups with cone posts
where four meet; plastic: square cups, flat ribs, a rim) holding egg-shaped eggs (broad end down, a
few paler shells, each a little tilted); the bag is a subdivided pillow pinched to its stitched ends,
with its fold sewn over; the pickup is cut from its side profile (wheel arches, the bonnet's slope,
the nose), pushed across and bevelled, its cab narrowing to the roof, glass proud of the panels,
mirrors, door seams, a slatted grille and lathed tyres with dished rims. `props.py` builds them, then
`bake-objects.py` and `export-animated.py` once per prop (the others in `SKIP`, the prop moved to the
origin), then step 8 as a baked asset (`yarn 3d:prepare`, meshopt).

**Not from TRELLIS.** Its models bring their own textures, which would break the one palette, so the
props are modelled on it instead (the 9.6 feeder stays the budget check's fixture).

## Look development (9.9b)

The kits are judged as the site will show them, on the real web stack, not in flat Blender previews.

**The workbench:** `/dev/look-dev` (in development and previews; 404 in production, never indexed).
React Three Fiber v9 and drei, with the production loaders (`src/lib/3d/loaders.ts`: meshopt). It shows the farm, a flock of broilers in
house A, the pickup and props; pick the time of day and the shot, and it shows the frame rate. For
screenshots: `?mood=dawn|noon|golden|night&shot=hero|inside|yard|birds|egg&flock=60&chrome=0`; the
birds take `clip`, `angle` and `t` (seconds), and the egg `p` (its progress, 0–1; without it, the
idle loop).

**The recipe** (`src/lib/3d/look.ts`, exact values for each time of day): AgX tone mapping (through
postprocessing; the renderer itself does none), one warm key light with PCSS soft shadows (4096² map
over the compound), a hemisphere fill (sky colour over the red earth's bounce), the bake kept as
ambient occlusion (`src/lib/3d/materials.ts`), distance fog in the haze colour, bloom on highlights only,
a light grade (saturation, contrast, vignette) and SMAA. The order matters: tone mapping comes before
the grade, which works in display range; grading the raw HDR image turns bright saturated colours
(the chick in the sun, red feeders) into NaN, which shows as black. Golden hour: the sun `#ffc07a` at 3.4, 13° up,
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
with `'wasm-unsafe-eval'` (the meshopt decoder's WebAssembly) and `blob:` in `connect-src` (textures the GLTF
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

## The engine (9.10)

Each visit gets a level, chosen once in the browser (`chooseLevel`, `src/lib/site/tier.ts`) from
Lite mode, Data Saver, reduced motion, the network, memory, cores and what WebGL says the GPU is:

| Level | Who gets it                                                 | What they see                                    |
| ----- | ----------------------------------------------------------- | ------------------------------------------------ |
| 0     | Lite, Data Saver, reduced motion, 2G, no WebGL              | the poster and CSS reveals; three.js never loads |
| 1     | 3G, a weak GPU (budget Mali, older Adreno, PowerVR), ≤ 2 GB | the scroll-scrubbed image sequence (9.14)        |
| 2     | everyone else                                               | real-time 3D at 0.75–1.25× resolution            |
| 3     | a strong GPU, or 8 GB and 8 cores, on a fast network        | real-time 3D at 1–1.75×                          |

`SceneSlot` holds a scene's place: the poster is always drawn by the server (so the page reads with
no script and the largest paint is the poster or the headline), and the scene's module is fetched only
at level 2 or more and within a screen and a half, then dropped once well past. `SceneCanvas` draws
with no antialiasing, lowers its resolution when drei's `PerformanceMonitor` sees frames slow, and
stops the frame loop off screen and while the page scrolls faster than 2,600 px a second. Scroll
reaches the scene through refs (`useScrollProgress`: GSAP's ScrollTrigger, scrubbed, optionally
pinned), never React state; on a desktop at level 2 or more, Lenis smooths the scroll and drives
ScrollTrigger.

## The hero (9.11)

The home page opens on one batch's life, scrubbed by scroll, and ends on the real app.

- Where: the hero section itself (`#hero-story`). At level 2 or 3 CSS makes it six screens tall (five of scroll: slow enough to catch every action) with
  a sticky inside, so the copy, the figures and the scene stay put while the story runs
  (`useScrollProgress(..., { sticky: true })`: from the section's top at the screen's top to its
  bottom at the screen's bottom). Stacked (under 64rem), the copy scrolls by and the figures (one row:
  age, birds alive, weight) and the scene stick under the header, the scene filling the height. At
  levels 0 and 1 nothing changes: the product hero, the figures as a finished batch.
- The timeline (`heroAt(progress)`, pure and tested): 0–0.5 the egg hatches (`HatchDriver`); 0.5–0.86
  the camera pulls back (eased) from the egg to the inside of house A to the farm (`heroCamera`, the
  egg, inside and hero framings from `shots.ts`), while the batch goes from day 1 to day 42; 0.88–0.97
  the canvas fades out and the product shot (the slot's poster, kept with `keepPoster`) fades in.
- The batch: 3,000 chicks; weight is the app's Ross 308 standard (`standardWeight`), mortality reaches
  4% front-loaded in the first week, feed is birds × weight × a conversion rising from 1.0 to 1.6.
  The scene writes the figures into the page's `data-hero-stat` elements when they change; the server
  draws day 42, so with no script it reads as a finished batch.
- In the scene: the egg stands on the house's real floor (a ray down the farm model), on a patch of
  litter with its own contact shadow; the flock (60 birds at level 2, 160 at 3) is kept 3 m clear of
  the egg, appears once the camera has pulled back, and grows in place (`FlockDriver.setSize`, size by
  the cube root of weight); the key light's shadow widens from 0.4 m to the compound (`shadowReach`).
- The 3D's content security policy (`wasm-unsafe-eval`, `blob:` for textures) now also covers `site.`
  hosts, so a preview shows the 3D as the live site will.

## A day on the farm (9.12)

The home page's four hours (`DAY`: 6:30 log the morning, 11:00 know what's in the store, 15:00 sell
20 birds, 20:00 see where the money went), each already ending on its real phone screen, walk past a
3D view of the farm that follows the day.

- Where: at level 2 or 3 the hours become a column of steps (phone and words, each about three
  quarters of a screen) beside a sticky view (desktop: on the right; stacked: across the top, 40% of
  the height, with the steps read below it). Nothing is pinned: the page scrolls as it always does.
  Below level 2 the slot is out of the layout and the hours stay a grid of phones.
- The timeline (`src/lib/site/day-story.ts`, pure and tested): `DAY_STOPS`, one per hour, each a mood
  from `LOOKS` and a framing: house A's feeders at dawn (the inside shot), the feed stacked by the
  store's door at noon (from its east side), the pickup on the yard at golden hour, and house A's open
  side at night with its lamps on over the flock. The scroll is the list of hours crossing a line (the
  screen's middle; 70% down on phones, below the view): each hour holds while its step is on the line
  (`HOLD`, 55% of its share), then the camera moves to the next, rising 8 m over what's between
  (`dayCamera`), and the light mixes into the next mood (`mixLook` in `look.ts`: every colour and
  number, the sun the shorter way round, the lamps fading up).
- In the scene: the farm, 60 birds in house A (160 at level 3) and the pickup, lit by one sky, sun,
  fill, fog and seven lamps (each house and the office's veranda) that follow the light every frame
  through refs; nothing re-renders. It loads the same files as the hero, so the home page's 3D stays
  1,222 KB of its 1,536.
- Any scene's frame loop holds during a fast scroll and starts again once the page has been still for
  `SETTLE_MS` (180 ms), so a jump down the page (a link, End) never leaves a scene frozen.
