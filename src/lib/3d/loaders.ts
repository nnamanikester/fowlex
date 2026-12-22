// How the site loads its 3D (docs/marketing-3d.md): GLB with meshopt geometry, and textures as PNG
// (the palette, exact) or WebP (the farm's lightmap), which the browser decodes itself. No KTX2: its
// Basis transcoder builds functions from strings at run time, which the site's content security policy
// (no 'unsafe-eval') refuses, so a KTX2 texture would never finish loading in production.
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/** Every asset under public/3d, by name: where the site fetches each one. */
export const ASSETS = {
  farm: "/3d/farm.glb",
  birds: "/3d/birds.glb",
  egg: "/3d/egg.glb",
  eggTray: "/3d/props/egg-tray.glb",
  eggCrate: "/3d/props/egg-crate.glb",
  feedBag: "/3d/props/feed-bag.glb",
  feeder: "/3d/props/feeder.glb",
  drinker: "/3d/props/drinker.glb",
  pickup: "/3d/props/pickup.glb",
} as const;

export type AssetName = keyof typeof ASSETS;

/** The glTF extensions the site's files may need; anything else (KTX2 above all) can't load here. */
export const SUPPORTED_EXTENSIONS = [
  "EXT_meshopt_compression",
  "KHR_mesh_quantization",
  "EXT_mesh_gpu_instancing",
  "EXT_texture_webp",
  "KHR_materials_unlit",
] as const;

/** Any GLTF loader: three's own, or three-stdlib's that drei uses. */
type GltfLoaderLike = { setMeshoptDecoder(decoder: never): unknown };

/** Sets a GLTF loader up for the site's files: meshopt. Pass it to drei's useGLTF extendLoader. */
export function configureLoader<L extends GltfLoaderLike>(loader: L): L {
  loader.setMeshoptDecoder(MeshoptDecoder as never);
  return loader;
}
