# 3D credits

Every file under `public/3d`, and every image or model made for the site's 3D (`design/site/`, test
fixtures): what it is, where it came from and under what licence. Add a row with every new asset
(see `docs/marketing-3d.md`, step 10 of the pipeline). Only licences that allow commercial use: CC0,
MIT, CC-BY (credited on the site), or made by Fowlex.

## Served (`public/3d`)

None yet: the farm kit (9.8) is the first.

## Not served

| File                             | What it is                                                                    | Source and steps                                                                                                                                                                                                                                                                                  | Licence                                                 |
| -------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `src/lib/3d/fixtures/feeder.glb` | Hanging tube feeder: the 9.6 toolkit test, kept as the budget check's fixture | Concept image: Recraft (V4.1 raster), 18 Dec 2026. Model: TRELLIS v1 ([trellis-community/TRELLIS](https://huggingface.co/spaces/trellis-community/TRELLIS)) from that image, 18 Dec 2026. Reduced in Blender 5.3 through the Blender MCP; compressed with gltf-transform (meshopt, KTX2 at 512²). | TRELLIS and the Space: MIT. Concept: Recraft free plan. |

## Design (`design/site/`, 9.7)

Not served. Recraft images were made on the free plan, 20 Dec 2026, Recraft V4.1 raster, from text
prompts only (no image inputs); their rights are to be transferred when Fowlex subscribes.

| File                                  | What it is                                       | Source                                                    | Licence                                   |
| ------------------------------------- | ------------------------------------------------ | --------------------------------------------------------- | ----------------------------------------- |
| `board/1-house-interior.webp`         | Style frame: inside a house                      | Recraft V4.1, text prompt                                 | Recraft free plan                         |
| `board/2-birds.webp`                  | Style frame: chick, grower, broiler, brown layer | Recraft V4.1, text prompt                                 | Recraft free plan                         |
| `board/3-hero-egg.webp`               | Style frame: the hero egg and chick              | Recraft V4.1, text prompt                                 | Recraft free plan                         |
| `board/4-eggs.webp`                   | Style frame: trays and crates of 30 eggs         | Recraft V4.1, text prompt                                 | Recraft free plan                         |
| `board/5-feed-store.webp`             | Style frame: feed bags in the store (cropped)    | Recraft V4.1, text prompt; cropped to remove a red barn   | Recraft free plan                         |
| `board/6-pickup.webp`                 | Style frame: the pickup at golden hour           | Recraft V4.1, text prompt                                 | Recraft free plan                         |
| `palette.png`                         | The palette atlas                                | Made by Fowlex: `yarn 3d:palette`                         | Fowlex                                    |
| `moods/*.webp`, `storyboard/*.webp`   | Blockout renders: four moods, the flock, aerial  | Made by Fowlex: `scripts/3d/blender/`, Blender 5.3, EEVEE | Fowlex                                    |
| `style-board.webp`, `storyboard.webp` | The boards                                       | Composed from the frames above                            | Recraft free plan (its frames) and Fowlex |

Not used: a Recraft V3 custom style ("Fowlex low-poly farm") made from three of the mood renders, and
one frame made with it; it copied the blockout too literally. The free plan also refused a V4 style.
