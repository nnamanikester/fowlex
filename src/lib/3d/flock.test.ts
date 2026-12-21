import { AnimationClip, Bone, Group, VectorKeyframeTrack } from "three";
import { describe, expect, it, vi } from "vitest";

import { clipFor, HOUSE_A, layFlock, seeded, startClip } from "./flock";

describe("seeded randomness", () => {
  it("gives the same numbers for the same seed, between 0 and 1", () => {
    const a = seeded(3);
    const b = seeded(3);
    const run = Array.from({ length: 50 }, () => a());
    expect(run).toEqual(Array.from({ length: 50 }, () => b()));
    expect(run.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(seeded(4)()).not.toBe(run[0]);
  });
});

describe("laying out a flock", () => {
  it("keeps every bird inside the house", () => {
    const birds = layFlock(300);
    expect(birds).toHaveLength(300);
    for (const b of birds) {
      expect(b.x).toBeGreaterThanOrEqual(HOUSE_A.minX);
      expect(b.x).toBeLessThanOrEqual(HOUSE_A.maxX);
      expect(b.z).toBeGreaterThanOrEqual(HOUSE_A.minZ);
      expect(b.z).toBeLessThanOrEqual(HOUSE_A.maxZ);
    }
  });

  it("mixes the clips and never starts two birds in step", () => {
    const birds = layFlock(200);
    const clips = new Set(birds.map((b) => b.clip));
    expect(clips).toEqual(new Set(["Idle", "Peck", "Walk"]));
    expect(birds.filter((b) => b.clip === "Idle").length).toBeGreaterThan(birds.length / 2);
    expect(new Set(birds.map((b) => b.offset)).size).toBe(200);
  });

  it("draws the same flock every time", () => {
    expect(layFlock(20)).toEqual(layFlock(20));
    expect(layFlock(20, HOUSE_A, 8)).not.toEqual(layFlock(20));
    expect(layFlock(0)).toEqual([]);
  });
});

describe("starting a bird's clip", () => {
  it("plays it from its offset at its own pace", () => {
    const action = { play: vi.fn(), time: 0, setEffectiveTimeScale: vi.fn() };
    expect(startClip(action, 1.25, 1.1)).toBe(action);
    expect(action.play).toHaveBeenCalled();
    expect(action.time).toBe(1.25);
    expect(action.setEffectiveTimeScale).toHaveBeenCalledWith(1.1);
  });
});

describe("a rig's own clip", () => {
  it("keeps only the tracks for that rig's bones", () => {
    const rig = new Group();
    rig.name = "BroilerRig";
    const root = new Bone();
    root.name = "Root_2";
    const head = new Bone();
    head.name = "Head_2";
    rig.add(root);
    root.add(head);
    const track = (name: string) => new VectorKeyframeTrack(`${name}.position`, [0, 1], [0, 0, 0, 1, 1, 1]);
    const all = new AnimationClip("Idle", 2, [track("Root"), track("Root_2"), track("Head_1"), track("Head_2")]);
    const own = clipFor(all, rig);
    expect(own.name).toBe("Idle");
    expect(own.duration).toBe(2);
    expect(own.tracks.map((t) => t.name)).toEqual(["Root_2.position", "Head_2.position"]);
  });
});
