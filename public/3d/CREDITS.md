# 3D credits

Every file under `public/3d`, and every image or model made for the site's 3D (`design/site/`, test
fixtures): what it is, where it came from and under what licence. Add a row with every new asset
(see `docs/marketing-3d.md`, step 10 of the pipeline). Only licences that allow commercial use: CC0,
MIT, CC-BY (credited on the site), or made by Fowlex.

## Served (`public/3d`)

| File                     | What it is                                                                                                                                                                                                            | Source and steps                                                                                                                                                                                                                                                                                                                                                         | Licence |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `farm.glb`               | The farm kit (9.8, detail pass 9.9b): two houses of 3 m bays, gables, aprons, ground, paths, puddles, instanced scatter, office, store, generator shed, water tank, wall and gate, trees, and the farm's small things | Modelled by Fowlex in Blender 5.3 through the Blender MCP (`scripts/3d/blender/farm-kit.py`), coloured from the palette atlas, ambient occlusion baked in Cycles (`bake.py`), compressed with gltf-transform (meshopt, ETC1S KTX2, GPU instancing), 21 Dec 2026. No library assets.                                                                                      | Fowlex  |
| `birds.glb`              | The birds (9.9b, part C): broiler, layer, grower and chick, three LODs each, with Idle, Peck, Walk and Flap                                                                                                           | Modelled, rigged and animated by Fowlex in Blender 5.3 (`scripts/3d/blender/birds.py`), occlusion and colour baked into vertex colours (`bake-birds.py`), compressed with gltf-transform (meshopt), 21 Dec 2026. No library assets.                                                                                                                                      | Fowlex  |
| `egg.glb`, `props/*.glb` | Kit 2 (9.9; the egg rebuilt in 9.9b, part D): the hero egg, its cap pieces, chick and Hatch clip; an egg tray, a plastic egg crate, a feed bag, a tube feeder, a bell drinker and a pickup                            | Modelled, rigged and animated by Fowlex in Blender 5.3 through the Blender MCP and headless (`scripts/3d/blender/birds.py`, `egg.py`, `props.py`), coloured from the palette atlas, light baked in Cycles (`bake-objects.py`, `bake-egg.py`), the egg's pieces simulated in Blender's rigid-body solver, compressed with gltf-transform, 20 Dec 2026. No library assets. | Fowlex  |

## Served on the site (`public/marketing`, 9.2)

Stills of the farm kit, shown on fowlex.com until its 3D arrives.

| File                                                                           | What it is                                                           | Source and steps                                                                                  | Licence |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------- |
| `farm-golden-1440.webp`                                                        | The home page's hero: the houses at golden hour                      | The look-dev render of `farm.glb` (`design/site/look-dev/before-hero-1440x900.webp`), 20 Dec 2026 | Fowlex  |
| `farm-dawn.webp`, `farm-noon.webp`, `farm-golden-mood.webp`, `farm-night.webp` | The farm at four times of day: the home page's day, About, the close | The 9.7 blockout renders (`design/site/moods/`), resized to 1200 × 750 WebP                       | Fowlex  |

## Not served

| File                             | What it is                                                                    | Source and steps                                                                                                                                                                                                                                                                                  | Licence                                       |
| -------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `src/lib/3d/fixtures/feeder.glb` | Hanging tube feeder: the 9.6 toolkit test, kept as the budget check's fixture | Concept image: Recraft (V4.1 raster), 18 Dec 2026. Model: TRELLIS v1 ([trellis-community/TRELLIS](https://huggingface.co/spaces/trellis-community/TRELLIS)) from that image, 18 Dec 2026. Reduced in Blender 5.3 through the Blender MCP; compressed with gltf-transform (meshopt, KTX2 at 512²). | TRELLIS and the Space: MIT. Concept: Recraft. |

## Design (`design/site/`, 9.7)

Not served. Recraft images are made on Fowlex's Recraft account, Recraft V4.1 raster, from text prompts.

| File                                  | What it is                                       | Source                                                    | Licence                         |
| ------------------------------------- | ------------------------------------------------ | --------------------------------------------------------- | ------------------------------- |
| `board/1-house-interior.webp`         | Style frame: inside a house                      | Recraft V4.1, text prompt                                 | Recraft                         |
| `board/2-birds.webp`                  | Style frame: chick, grower, broiler, brown layer | Recraft V4.1, text prompt                                 | Recraft                         |
| `board/3-hero-egg.webp`               | Style frame: the hero egg and chick              | Recraft V4.1, text prompt                                 | Recraft                         |
| `board/4-eggs.webp`                   | Style frame: trays and crates of 30 eggs         | Recraft V4.1, text prompt                                 | Recraft                         |
| `board/5-feed-store.webp`             | Style frame: feed bags in the store (cropped)    | Recraft V4.1, text prompt; cropped to remove a red barn   | Recraft                         |
| `board/6-pickup.webp`                 | Style frame: the pickup at golden hour           | Recraft V4.1, text prompt                                 | Recraft                         |
| `board/7-gable-end.webp`              | Reference for 9.8: the gable end                 | Recraft V4.1 with the Fowlex V4 style, text prompt        | Recraft                         |
| `palette.png`                         | The palette atlas                                | Made by Fowlex: `yarn 3d:palette`                         | Fowlex                          |
| `kit-birds-egg/*.webp`                | Review renders of kit 2                          | Made by Fowlex: the baked kit in Blender, EEVEE, unlit    | Fowlex                          |
| `kit-farm/*.webp`                     | Review renders of the farm kit                   | Made by Fowlex: the baked kit in Blender, EEVEE, unlit    | Fowlex                          |
| `moods/*.webp`, `storyboard/*.webp`   | Blockout renders: four moods, the flock, aerial  | Made by Fowlex: `scripts/3d/blender/`, Blender 5.3, EEVEE | Fowlex                          |
| `style-board.webp`, `storyboard.webp` | The boards                                       | Composed from the frames above                            | Recraft (its frames) and Fowlex |

Not used: a Recraft V3 custom style made from three of the mood renders, and one frame made with it;
it copied the blockout too literally. It was replaced by the V4 style made from the concept frames.

## Look development (`design/site/look-dev/`, 9.9b)

The comparison with the reference sites is kept outside the repo: their frames are other studios' work.

| File                                                                                                                     | What it is                                                                                                       | Source                          | Licence |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------- |
| `before-hero-*.webp`, `after-hero-*.webp`, `farm-*.webp`, `birds-*.webp`, `flock-*.webp`, `egg-*.webp`, `egg-hatch.webm` | The look-dev page's shots (the hero, the birds, the egg's hatch and a screen recording of it), desktop and phone | Made by Fowlex: `/dev/look-dev` | Fowlex  |

## Code served with the 3D

| File                       | What it is                                        | Source                                                | Licence    |
| -------------------------- | ------------------------------------------------- | ----------------------------------------------------- | ---------- |
| `basis/basis_transcoder.*` | The Basis Universal transcoder, for KTX2 textures | three.js 0.187 (`examples/jsm/libs/basis`), unchanged | Apache-2.0 |
