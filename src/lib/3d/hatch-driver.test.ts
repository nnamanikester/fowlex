import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  PointsMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from "three";
import { describe, expect, it } from "vitest";

import { HatchDriver, makeMotes } from "./hatch-driver";

/** A scene like egg.glb's: a shell piece that rises over the clip, and the chick. */
function egg() {
  const root = new Group();
  const piece = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: "EggShell" }));
  piece.name = "EggPiece0";
  const chick = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: "BirdColour" }));
  chick.name = "EggChick";
  root.add(piece, chick);
  const clip = new AnimationClip("Hatch", 7, [new NumberKeyframeTrack("EggPiece0.position[y]", [0, 7], [0, 7])]);
  return { root, clip };
}

const pieceOf = (d: HatchDriver) => d.scene.getObjectByName("EggPiece0") as Mesh;

describe("driving the hatch", () => {
  it("gives the shell its own material and leaves the chick's, on a copy of the scene", () => {
    const { root, clip } = egg();
    const d = new HatchDriver(root, [clip]);
    expect(d.scene).not.toBe(root);
    expect((pieceOf(d).material as MeshStandardMaterial).customProgramCacheKey()).toBe("egg-shell");
    expect((d.scene.getObjectByName("EggChick") as Mesh).material).toBe(
      (root.getObjectByName("EggChick") as Mesh).material,
    );
    expect(pieceOf(d).castShadow).toBe(true);
  });

  it("holds the clip at progress, cracks the shell and lets the dust in", () => {
    const { root, clip } = egg();
    const d = new HatchDriver(root, [clip]);
    d.update(0.016, 0.5);
    expect(pieceOf(d).position.y).toBeCloseTo(3.5, 3);
    expect(d.uniforms.uCrack.value).toBe(1);
    expect((d.motes.material as PointsMaterial).opacity).toBeGreaterThan(0);
    d.update(0.016, 0);
    expect(pieceOf(d).position.y).toBeCloseTo(0, 3);
    expect(d.uniforms.uCrack.value).toBe(0);
    expect((d.motes.material as PointsMaterial).opacity).toBe(0);
    d.update(0.016, 1);
    expect(pieceOf(d).position.y).toBeLessThan(7); // held just before the clip's end, never wrapped
    expect(pieceOf(d).position.y).toBeGreaterThan(6.9);
  });

  it("plays its idle loop without progress", () => {
    const { root, clip } = egg();
    const d = new HatchDriver(root, [clip]);
    d.update(3.5);
    expect(pieceOf(d).position.y).toBeCloseTo(3.5, 3);
    d.dispose(); // as React does once in development: the next update plays it again
    d.update(0, 0.5);
    expect(pieceOf(d).position.y).toBeCloseTo(3.5, 3);
  });

  it("copes with a scene without the clip", () => {
    const d = new HatchDriver(new Group(), []);
    expect(d.update(0.1, 0.2).progress).toBe(0.2);
  });
});

describe("a skinned chick in the copy", () => {
  it("moves with the copy's own bones, not the original's", () => {
    const root = new Group();
    const bone = new Bone();
    bone.name = "Root";
    const geometry = new BoxGeometry();
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Array(count * 4).fill(0), 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(new Array(count).fill([1, 0, 0, 0]).flat(), 4));
    const chick = new SkinnedMesh(geometry, new MeshStandardMaterial({ name: "BirdColour" }));
    chick.name = "EggChick";
    root.add(bone, chick);
    chick.bind(new Skeleton([bone]));
    const clip = new AnimationClip("Hatch", 7, [new NumberKeyframeTrack("Root.position[y]", [0, 7], [0, 7])]);
    const d = new HatchDriver(root, [clip]);
    d.update(0, 0.5);
    const copy = d.scene.getObjectByName("EggChick") as SkinnedMesh;
    expect(copy.skeleton.bones[0]).toBe(d.scene.getObjectByName("Root"));
    expect(copy.skeleton.bones[0].position.y).toBeCloseTo(3.5, 3);
    expect(bone.position.y).toBe(0);
  });
});

describe("the dust", () => {
  it("is the same every time, in a beam over the egg, unseen until the shell gives", () => {
    const a = makeMotes(10, 3);
    const b = makeMotes(10, 3);
    expect(Array.from(a.geometry.getAttribute("position").array)).toEqual(
      Array.from(b.geometry.getAttribute("position").array),
    );
    const ys = Array.from({ length: 10 }, (_, i) => a.geometry.getAttribute("position").getY(i));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0.01);
    expect((a.material as PointsMaterial).opacity).toBe(0);
  });
});
