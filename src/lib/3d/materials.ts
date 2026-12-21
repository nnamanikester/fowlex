// The kits are exported unlit with their light baked into vertex colours (and the ground's lightmap).
// Under the look-dev recipe they're lit for real: a key light with soft shadows does the direct light,
// and the bake is kept as ambient occlusion (crevices, under roofs, inside houses).
import { Color, type Material, type Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D } from "three";

/** How much of the baked light stays, as occlusion (0 none, 1 all of it). */
export const BAKED_AO = 0.5;
/** The bake was lifted to 0.3–0.35 and peaks near 0.65–0.9; this brings its open areas back to 1. */
export const BAKED_GAIN = 1.45;

/**
 * GLSL that turns the vertex colours (the bake) into occlusion: full where the bake is bright, darker
 * where it was shaded, blended by `bakedAo`. It replaces three's `diffuseColor *= vColor`.
 */
export function bakedAoChunk(strength = BAKED_AO, gain = BAKED_GAIN) {
  return `#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
  diffuseColor.rgb *= mix( vec3( 1.0 ), clamp( vColor.rgb * ${gain.toFixed(3)}, 0.0, 1.0 ), ${strength.toFixed(3)} );
#endif`;
}

/** A lit material in place of a baked unlit one: same map and lightmap, flat-shaded, matte. */
export function litFrom(material: Material, options: { strength?: number; gain?: number } = {}) {
  if (!(material instanceof MeshBasicMaterial)) return material;
  const lit = new MeshStandardMaterial({
    name: material.name,
    map: material.map,
    color: new Color().copy(material.color),
    vertexColors: material.vertexColors,
    // The ground's lightmap came through glTF's occlusion slot on uv1: it stays occlusion here.
    aoMap: material.aoMap,
    aoMapIntensity: material.aoMap ? 0.45 : 0,
    flatShading: true,
    roughness: 0.92,
    metalness: 0,
    side: material.side,
  });
  if (material.vertexColors) {
    const chunk = bakedAoChunk(options.strength, options.gain);
    lit.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", chunk);
    };
    lit.customProgramCacheKey = () => `baked-ao-${chunk.length}-${options.strength ?? BAKED_AO}`;
  }
  return lit;
}

/** Lights a loaded scene: every mesh gets lit materials and casts and receives shadows. */
export function lightScene(root: Object3D, options?: { strength?: number; gain?: number }) {
  let meshes = 0;
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => litFrom(m, options))
      : litFrom(mesh.material, options);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes++;
  });
  return meshes;
}
