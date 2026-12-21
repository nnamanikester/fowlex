// Drives the hero egg (9.9b part D): a copy of egg.glb's scene with the shell's material, the Hatch
// clip held at the time progress gives, the crack's reach, and the dust in the light. A plain class so
// a React component only calls update() each frame.
import {
  AdditiveBlending,
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  type Mesh,
  type Object3D,
  Points,
  PointsMaterial,
} from "three";

import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { shellMaterial, type ShellUniforms, shellUniforms } from "./egg-shell";
import { seeded } from "./flock";
import { HATCH_SECONDS, hatchAt, loopProgress } from "./hatch";

/** Dust in the light: soft points in a slanting beam over the egg, never bright enough to bloom. */
export function makeMotes(count = 70, seed = 11) {
  const rng = seeded(seed);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = rng();
    pos.set(
      [-0.12 + t * 0.24 + (rng() - 0.5) * 0.05, 0.01 + rng() * 0.16, -0.06 + t * 0.12 + (rng() - 0.5) * 0.05],
      i * 3,
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  const material = new PointsMaterial({
    size: 0.0022,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
    color: "#ffe2b0",
  });
  return new Points(geometry, material);
}

export class HatchDriver {
  readonly scene: Object3D;
  readonly motes: Points;
  readonly uniforms: ShellUniforms = shellUniforms();
  private readonly mixer: AnimationMixer;
  private readonly action: AnimationAction | null;
  private clock = 0;

  constructor(source: Object3D, clips: AnimationClip[]) {
    // SkeletonUtils.clone, not clone(): the chick is skinned, and a plain copy would leave its skin
    // bound to the original's bones, which never move.
    this.scene = cloneSkinned(source);
    this.scene.traverse((n) => {
      const mesh = n as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      if (!Array.isArray(mesh.material) && mesh.material.name === "EggShell")
        mesh.material = shellMaterial(mesh.material, this.uniforms);
    });
    this.mixer = new AnimationMixer(this.scene);
    const clip = clips.find((a) => a.name === "Hatch");
    this.action = clip ? this.mixer.clipAction(clip) : null;
    this.motes = makeMotes();
  }

  /** One frame: progress pins the hatch (0-1); without it, the idle loop plays. Returns the state. */
  update(delta: number, progress?: number) {
    this.clock += delta;
    // (Re)started here, not in the constructor: React may stop it once in development (dispose, then
    // the same driver again), and play() on a playing action changes nothing.
    this.action?.play();
    const state = hatchAt(progress ?? loopProgress(this.clock));
    this.mixer.setTime(Math.min(state.time, HATCH_SECONDS - 1e-3));
    this.uniforms.uCrack.value = state.crack;
    (this.motes.material as PointsMaterial).opacity = 0.55 * state.motes;
    this.motes.rotation.y = this.clock * 0.04;
    this.motes.position.y = Math.sin(this.clock * 0.3) * 0.004;
    return state;
  }

  dispose() {
    this.mixer.stopAllAction();
  }
}
