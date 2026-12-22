// Drives a flock drawn by distance (9.9b): the nearest birds are skinned and animated (LOD0, a pool of
// at most TIERS.maxNear), the middle ring is one instanced LOD1 mesh with a cheap peck-bob, and the far
// ring one instanced LOD2 mesh, still. Tiers are re-chosen a few times a second from the camera. A plain
// class so a React component only calls update() each frame.
import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  type BufferGeometry,
  Euler,
  InstancedMesh,
  type Material,
  Matrix4,
  type Mesh,
  type Object3D,
  Quaternion,
  type SkinnedMesh,
  Float32BufferAttribute,
  Vector3,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { assignTiers, bob, clipFor, type FlockBird, startClip, type Tier, TIERS } from "./flock";

export const RETIER_EVERY = 0.3;
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/**
 * A plain (unskinned) copy of a rig's mesh in its rest pose, as the rig stands (its own rotation and
 * scale kept, its position on the stage dropped): what an instanced ring draws, so an instance placed
 * at a spot looks like the animated bird would there. A skinned mesh's raw positions are in bind space
 * (and, after compression, quantized to −1…1 with the scale folded into the skin's bind matrices), so
 * they are moved once by the bones as they stand. Never skeleton.pose(): that undoes the folded scale.
 */
export function restGeometry(mesh: Mesh, rig: Object3D): BufferGeometry {
  rig.updateMatrixWorld(true);
  const parent = rig.parent ? rig.parent.matrixWorld.clone().invert() : new Matrix4();
  const toRig = new Matrix4()
    .makeTranslation(-rig.position.x, -rig.position.y, -rig.position.z)
    .multiply(parent)
    .multiply(mesh.matrixWorld);
  const g = (mesh.geometry as BufferGeometry).clone();
  const skinned = mesh as SkinnedMesh;
  // Into plain float buffers: the file's are quantized (16-bit positions, 8-bit normals), which can't
  // hold posed values or freshly computed normals.
  const src = g.getAttribute("position");
  const pos = new Float32BufferAttribute(new Float32Array(src.count * 3), 3);
  const v = new Vector3();
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i);
    if (skinned.isSkinnedMesh) skinned.applyBoneTransform(i, v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute("position", pos);
  g.deleteAttribute("normal");
  g.deleteAttribute("skinIndex");
  g.deleteAttribute("skinWeight");
  g.applyMatrix4(toRig);
  g.computeVertexNormals();
  return g;
}

/** The mesh for one level of detail under a rig: the one whose name ends in _LOD<n>. */
export function lodMesh(rig: Object3D, lod: number) {
  let found: Mesh | undefined;
  rig.traverse((n) => {
    if ((n as Mesh).isMesh && n.name.endsWith(`_LOD${lod}`)) found = n as Mesh;
  });
  return found;
}

type PoolBird = { bird: Object3D; mixer: AnimationMixer; actions: Record<string, AnimationAction>; spot: number };

export class FlockDriver {
  readonly mid: InstancedMesh;
  readonly far: InstancedMesh;
  readonly pool: PoolBird[];
  tiers: Tier[] = [];
  /** The whole flock's size against grown birds (the hero grows it from chick to day 42). */
  size = 1;
  private since = RETIER_EVERY;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(
    readonly source: Object3D,
    clips: AnimationClip[],
    readonly spots: FlockBird[],
    readonly maxNear = TIERS.maxNear,
  ) {
    const ring = (lod: number) => {
      const mesh = lodMesh(source, lod);
      if (!mesh) throw new Error(`the rig has no LOD${lod} mesh`);
      const inst = new InstancedMesh(restGeometry(mesh, source), mesh.material as Material, Math.max(spots.length, 1));
      inst.castShadow = inst.receiveShadow = true;
      inst.frustumCulled = false;
      for (let i = 0; i < spots.length; i++) inst.setMatrixAt(i, HIDDEN);
      return inst;
    };
    this.mid = ring(1);
    this.far = ring(2);
    this.pool = Array.from({ length: Math.min(maxNear, spots.length) }, () => {
      const bird = cloneSkinned(source);
      bird.traverse((n) => {
        if ((n as Mesh).isMesh) n.visible = n.name.endsWith("_LOD0");
      });
      bird.visible = false;
      const mixer = new AnimationMixer(bird);
      const actions = Object.fromEntries(clips.map((clip) => [clip.name, mixer.clipAction(clipFor(clip, bird))]));
      return { bird, mixer, actions, spot: -1 };
    });
  }

  /** Everything to add to the scene. */
  get objects(): Object3D[] {
    return [this.mid, this.far, ...this.pool.map((b) => b.bird)];
  }

  /** One frame: re-tier now and then, advance the animated birds, bob the middle ring. */
  update(camera: { position: Vector3 }, time: number, delta: number) {
    this.since += delta;
    if (this.since >= RETIER_EVERY) {
      this.since = 0;
      this.retier(camera.position);
    }
    for (const b of this.pool) if (b.spot >= 0) b.mixer.update(delta);
    this.spots.forEach((s, i) => {
      if (this.tiers[i] !== 1) return this.mid.setMatrixAt(i, HIDDEN);
      const { lift, pitch } = bob(time, s.offset);
      this.mid.setMatrixAt(i, this.matrix(s, lift, pitch));
    });
    this.mid.instanceMatrix.needsUpdate = true;
  }

  /** Grows (or shrinks) every bird where it stands: the animated ones, and both instanced rings. */
  setSize(size: number) {
    if (Math.abs(size - this.size) < 0.002) return;
    this.size = size;
    for (const b of this.pool) if (b.spot >= 0) b.bird.scale.setScalar(this.spots[b.spot].scale * size);
    this.spots.forEach((s, i) => this.far.setMatrixAt(i, this.tiers[i] === 2 ? this.matrix(s, 0, 0) : HIDDEN));
    this.far.instanceMatrix.needsUpdate = true;
  }

  retier(eye: Vector3) {
    this.tiers = assignTiers(
      this.spots.map((s) => eye.distanceTo(this.p.set(s.x, 0.2, s.z))),
      {
        ...TIERS,
        maxNear: this.maxNear,
      },
    );
    // The pool goes to this round's near birds; a bird that stays near keeps its slot (and its clip).
    const near = new Set(this.spots.map((_, i) => i).filter((i) => this.tiers[i] === 0));
    for (const b of this.pool) if (near.has(b.spot)) near.delete(b.spot);
    const waiting = [...near];
    for (const b of this.pool) {
      if (b.spot >= 0 && this.tiers[b.spot] === 0) continue;
      const next = waiting.shift();
      if (next === undefined) {
        b.spot = -1;
        b.bird.visible = false;
        b.mixer.stopAllAction();
      } else this.place(b, next);
    }
    this.spots.forEach((s, i) => this.far.setMatrixAt(i, this.tiers[i] === 2 ? this.matrix(s, 0, 0) : HIDDEN));
    this.far.instanceMatrix.needsUpdate = true;
  }

  private place(b: PoolBird, index: number) {
    const s = this.spots[index];
    b.spot = index;
    b.bird.visible = true;
    b.bird.position.set(s.x, 0.06, s.z);
    b.bird.rotation.set(0, s.heading, 0);
    b.bird.scale.setScalar(s.scale * this.size);
    b.mixer.stopAllAction();
    const action = b.actions[s.clip];
    if (action) startClip(action, s.offset, s.speed);
  }

  private matrix(s: FlockBird, lift: number, pitch: number) {
    this.q.setFromEuler(this.e.set(pitch, s.heading, 0, "YXZ"));
    return this.m.compose(this.p.set(s.x, 0.06 + lift * this.size, s.z), this.q, this.s.setScalar(s.scale * this.size));
  }

  dispose() {
    for (const b of this.pool) b.mixer.stopAllAction();
  }
}
