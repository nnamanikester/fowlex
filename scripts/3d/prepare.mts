/**
 * Prepares a baked GLB from Blender for compression: unlit materials, no normals
 * (src/lib/3d/baked.ts). See docs/marketing-3d.md, step 8.
 *
 *   yarn 3d:prepare raw.glb prepared.glb
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

import { prepareBaked } from "../../src/lib/3d/baked";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage: yarn 3d:prepare <raw.glb> <prepared.glb>");
  process.exit(1);
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const stripped = prepareBaked(doc);
await io.write(output, doc);
console.log(`${input} → ${output}: unlit, normals removed from ${stripped} primitives`);
