import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";

import type { FlockBird } from "./flock";
import { FlockDriver, lodMesh, restGeometry, RETIER_EVERY } from "./flock-driver";

/** A rig like birds.glb's: a root bone and three meshes, LOD0 to LOD2. */
function rig() {
  const r = new Group();
  r.name = "BroilerRig";
  const root = new Bone();
  root.name = "Root";
  r.add(root);
  for (const lod of [0, 1, 2]) {
    const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    m.name = `Broiler_LOD${lod}`;
    r.add(m);
  }
  return r;
}

const clip = new AnimationClip("Idle", 2, [new NumberKeyframeTrack("Root.position[y]", [0, 2], [0, 0.1])]);
const spot = (x: number, z = 0): FlockBird => ({ x, z, heading: 0, scale: 1, clip: "Idle", offset: 0.5, speed: 1 });
const eye = (x: number) => ({ position: new Vector3(x, 1.5, 0) });
const visible = (d: FlockDriver) => d.pool.filter((b) => b.bird.visible).length;
const shown = (m: { getMatrixAt(i: number, out: Matrix4): void; count: number }) => {
  let n = 0;
  const out = new Matrix4();
  for (let i = 0; i < m.count; i++) {
    m.getMatrixAt(i, out);
    if (out.determinant() !== 0) n++;
  }
  return n;
};

describe("finding a level of detail", () => {
  it("finds the mesh by its name, and nothing for a level the rig doesn't have", () => {
    expect(lodMesh(rig(), 1)?.name).toBe("Broiler_LOD1");
    expect(lodMesh(rig(), 3)).toBeUndefined();
  });

  it("refuses a rig without its levels", () => {
    expect(() => new FlockDriver(new Group(), [], [spot(0)])).toThrow("no LOD1 mesh");
  });
});

describe("a ring's geometry", () => {
  it("is the mesh as its bones hold it, without skinning", () => {
    // (In birds.glb the bind matrices also carry the quantization's scale; the bones apply it here.)
    const geometry = new BoxGeometry(1, 1, 1);
    const bone = new Bone();
    bone.position.set(0, 2, 0);
    const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Array(count * 4).fill(0), 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(new Array(count).fill([1, 0, 0, 0]).flat(), 4));
    const rig = new Group();
    rig.add(bone, mesh);
    mesh.bind(new Skeleton([bone]));
    bone.position.set(0, 5, 0); // the bone has moved 3 up since binding: the mesh goes with it
    const rest = restGeometry(mesh, rig);
    rest.computeBoundingBox();
    expect(rest.getAttribute("skinIndex")).toBeUndefined();
    expect(rest.boundingBox!.min.y).toBeCloseTo(4.5, 5); // bound at 2, now at 5: up 3 (bind −0.5 → 2.5, +2 from the bone's own place)
    expect(rest.boundingBox!.max.y - rest.boundingBox!.min.y).toBeCloseTo(1, 5);
  });

  it("keeps the rig's own turn and scale and drops its place on the stage", () => {
    const root = new Group();
    const rig = new Group();
    rig.position.set(10, 0, 0);
    rig.scale.setScalar(2);
    rig.rotation.x = Math.PI / 2; // as an exporter's axis change might leave it
    const mesh = new Mesh(new BoxGeometry(1, 1, 4)); // long along z
    rig.add(mesh);
    root.add(rig);
    const rest = restGeometry(mesh, rig);
    rest.computeBoundingBox();
    const size = rest.boundingBox!.getSize(new Vector3());
    expect(size.y).toBeCloseTo(8, 5); // turned up and doubled
    expect(rest.boundingBox!.getCenter(new Vector3()).x).toBeCloseTo(0, 5);
  });
});

describe("drawing a flock by distance", () => {
  // Birds every 5 m along x: near the camera at x = 0, then the middle ring, then far away.
  const spots = Array.from({ length: 20 }, (_, i) => spot(i * 5));

  it("animates the near birds from its pool, instances the middle and far rings", () => {
    const d = new FlockDriver(rig(), [clip], spots, 48);
    d.update(eye(0), 0, RETIER_EVERY);
    const near = d.tiers.filter((t) => t === 0).length;
    expect(near).toBeGreaterThan(0);
    expect(visible(d)).toBe(near);
    expect(shown(d.mid)).toBe(d.tiers.filter((t) => t === 1).length);
    expect(shown(d.far)).toBe(d.tiers.filter((t) => t === 2).length);
    expect(d.objects).toHaveLength(2 + d.pool.length);
  });

  it("keeps the animated birds to its pool's size", () => {
    const crowd = Array.from({ length: 30 }, (_, i) => spot(i * 0.1));
    const d = new FlockDriver(rig(), [clip], crowd, 8);
    expect(d.pool).toHaveLength(8);
    d.update(eye(0), 0, RETIER_EVERY);
    expect(visible(d)).toBe(8);
    expect(d.tiers.filter((t) => t === 0)).toHaveLength(8);
  });

  it("moves the pool when the camera moves, and only re-tiers now and then", () => {
    const d = new FlockDriver(rig(), [clip], spots, 48);
    d.update(eye(0), 0, RETIER_EVERY);
    const before = d.tiers.slice();
    d.update(eye(95), 0.1, 0.1); // too soon: no re-tier
    expect(d.tiers).toEqual(before);
    d.update(eye(95), 0.4, RETIER_EVERY);
    expect(d.tiers[0]).toBe(2);
    expect(d.tiers[19]).toBe(0);
    expect(d.pool.filter((b) => b.bird.visible).every((b) => d.tiers[b.spot] === 0)).toBe(true);
  });

  it("grows every bird where it stands, near, middle and far", () => {
    const d = new FlockDriver(rig(), [clip], spots, 48);
    d.update(eye(0), 0, RETIER_EVERY);
    d.setSize(0.4);
    const near = d.pool.find((b) => b.spot >= 0)!;
    expect(near.bird.scale.x).toBeCloseTo(0.4);
    expect(near.bird.position.x).toBe(spots[near.spot].x);
    const far = d.tiers.indexOf(2);
    const m = new Matrix4();
    d.far.getMatrixAt(far, m);
    const pos = new Vector3().setFromMatrixPosition(m);
    expect(pos.x).toBe(spots[far].x);
    expect(new Vector3().setFromMatrixScale(m).x).toBeCloseTo(0.4);
    // A bird placed later is the flock's size too; a tiny change does nothing.
    d.update(eye(60), 0.4, RETIER_EVERY);
    expect(d.pool.filter((b) => b.spot >= 0).every((b) => Math.abs(b.bird.scale.x - 0.4) < 1e-6)).toBe(true);
    d.setSize(0.401);
    expect(d.size).toBe(0.4);
  });

  it("hides pool birds it doesn't need, and stops them", () => {
    const d = new FlockDriver(rig(), [clip], [spot(0), spot(100)], 2);
    d.update(eye(0), 0, RETIER_EVERY);
    expect(visible(d)).toBe(1);
    d.dispose();
  });
});
