// The hero egg's shell (9.9b part D): a standard lit material with three additions in its shader.
// - The cracks: faces with _CRACKT >= 0 are crack ribbons, drawn only where _CRACKT <= the crack's
//   reach (hatch.ts), so they spread along the shell; everything else (-1 the outside, -2 the inside and cut edges) is always drawn.
// - Fine speckles: a few cells of a 3D grid in world space, darkened (crisper than vertex colours).
// - A soft subsurface look: a wrap term warms the side turned from the light, so the shell reads as
//   thin and lit through rather than a hard terminator.
// - A warm rim: fresnel light at the silhouette, bright enough to bloom (and nothing else on it is).
// Wrap and rim light only the outside: the cut edges sit side-on to the eye and would glow at every seam.
import { Color, type Material, MeshStandardMaterial } from "three";

export type ShellUniforms = {
  uCrack: { value: number };
  uRim: { value: number };
  uRimColor: { value: Color };
  uWrap: { value: number };
  uSpeck: { value: number };
};

export function shellUniforms(): ShellUniforms {
  return {
    uCrack: { value: 0 },
    uRim: { value: 1.6 },
    uRimColor: { value: new Color("#ffc78c") },
    uWrap: { value: 0.35 },
    uSpeck: { value: 0.35 },
  };
}

export const SHELL_VERTEX = {
  head: "#include <common>\nattribute float _crackt;\nvarying float vCrackT;\nvarying vec3 vSpeck;",
  body: "#include <begin_vertex>\nvCrackT = _crackt;\nvSpeck = (modelMatrix * vec4(position, 1.0)).xyz;",
};

export const SHELL_FRAGMENT = {
  head: "#include <common>\nuniform float uCrack;\nuniform float uRim;\nuniform vec3 uRimColor;\nuniform float uWrap;\nuniform float uSpeck;\nvarying float vCrackT;\nvarying vec3 vSpeck;\nfloat speckHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }",
  // the crack ribbons: hidden until the crack reaches them
  clip: "#include <clipping_planes_fragment>\nif (vCrackT >= 0.0 && vCrackT > uCrack) discard;",
  // fine brown speckles on the outside: a few cells of a 3D grid, darkened (the egg is ~6 cm tall)
  speck: `#include <color_fragment>
if (vCrackT > -1.5 && vCrackT < -0.5) {
  vec3 cell = floor(vSpeck * 1400.0);
  float h = speckHash(cell);
  float d = length(fract(vSpeck * 1400.0) - 0.5);
  float dot1 = step(0.93, h) * (1.0 - smoothstep(0.18, 0.42, d));
  diffuseColor.rgb *= 1.0 - uSpeck * dot1 * vec3(1.0, 1.1, 1.25);
}`,
  // rim and wrap, as emitted light on top of the real lighting
  emit: `#include <emissivemap_fragment>
{
  vec3 viewDir = normalize(vViewPosition);
  float facing = clamp(dot(normalize(normal), viewDir), 0.0, 1.0);
  float outside = step(-1.5, vCrackT) * step(vCrackT, -0.5); // the outside only: not the cracks, the inside or the cut edges
  totalEmissiveRadiance += uRimColor * pow(1.0 - facing, 3.0) * uRim * outside;
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.82, 0.62) * uWrap * (1.0 - facing) * outside;
}`,
};

/** Turns a loaded shell material into the egg's: same colours, plus the cracks, wrap and rim. */
export function shellMaterial(source: Material, uniforms: ShellUniforms) {
  const m =
    source instanceof MeshStandardMaterial
      ? source.clone()
      : new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  m.vertexColors = true;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", SHELL_VERTEX.head)
      .replace("#include <begin_vertex>", SHELL_VERTEX.body);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", SHELL_FRAGMENT.head)
      .replace("#include <clipping_planes_fragment>", SHELL_FRAGMENT.clip)
      .replace("#include <color_fragment>", SHELL_FRAGMENT.speck)
      .replace("#include <emissivemap_fragment>", SHELL_FRAGMENT.emit);
  };
  m.customProgramCacheKey = () => "egg-shell";
  return m;
}
