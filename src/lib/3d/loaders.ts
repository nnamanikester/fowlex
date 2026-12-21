// How the site loads its 3D (docs/marketing-3d.md): GLB with meshopt geometry and KTX2 (Basis)
// textures. The Basis transcoder is served from /3d/basis/, never a CDN.
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export const BASIS_PATH = "/3d/basis/";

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

/** The one KTX2 loader a renderer uses (it holds a pool of transcoder workers, so it's shared). */
const ktx2 = new WeakMap<object, KTX2Loader>();

type Renderer = Parameters<KTX2Loader["detectSupport"]>[0];

export function ktx2For(renderer: Renderer, make: () => KTX2Loader = () => new KTX2Loader()) {
  let loader = ktx2.get(renderer);
  if (!loader) {
    loader = make().setTranscoderPath(BASIS_PATH).detectSupport(renderer);
    ktx2.set(renderer, loader);
  }
  return loader;
}

/** Any GLTF loader: three's own, or three-stdlib's that drei uses. */
type GltfLoaderLike = { setMeshoptDecoder(decoder: never): unknown; setKTX2Loader(loader: never): unknown };

/** Sets a GLTF loader up for the site's files: meshopt and KTX2. Pass it to drei's useGLTF extendLoader. */
export function configureLoader<L extends GltfLoaderLike>(loader: L, renderer: Renderer, make?: () => KTX2Loader): L {
  loader.setMeshoptDecoder(MeshoptDecoder as never);
  loader.setKTX2Loader(ktx2For(renderer, make) as never);
  return loader;
}
