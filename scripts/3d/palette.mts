/**
 * Writes the palette atlas (src/lib/3d/palette.ts) as a 1024² PNG, the one texture every 3D asset
 * is coloured from. See docs/marketing-3d.md.
 *
 *   yarn 3d:palette                    # design/site/palette.png
 *   yarn 3d:palette path/to/atlas.png
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { ATLAS, atlasPixels, PALETTE } from "../../src/lib/3d/palette";
import { encodePng } from "../../src/lib/3d/png";

const out = resolve(process.argv[2] ?? "design/site/palette.png");
await mkdir(dirname(out), { recursive: true });
await writeFile(out, encodePng(ATLAS.size, ATLAS.size, atlasPixels()));
console.log(`${PALETTE.length} colours → ${out}`);
