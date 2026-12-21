import { AnimationClip, Bone, Group, VectorKeyframeTrack } from "three";
import { describe, expect, it, vi } from "vitest";

import { assignTiers, bob, clipFor, clipOf, CLIPS, HOUSE_A, layFlock, seeded, startClip, TIERS } from "./flock";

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

describe("drawing a flock by distance", () => {
  it("animates the near birds, bobs the middle ones and simplifies the far ones", () => {
    expect(assignTiers([2, 13.9, 14.1, 31, 33, 200])).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("never animates more than its limit: the nearest keep it, the rest drop a tier", () => {
    const distances = Array.from({ length: 60 }, (_, i) => 13 - i * 0.2);
    const tiers = assignTiers(distances, { near: 14, mid: 32, maxNear: 10 });
    expect(tiers.filter((t) => t === 0)).toHaveLength(10);
    const animated = distances.filter((_, i) => tiers[i] === 0);
    const bobbing = distances.filter((_, i) => tiers[i] === 1);
    expect(Math.max(...animated)).toBeLessThan(Math.min(...bobbing));
  });

  it("uses the default rules", () => {
    expect(TIERS.maxNear).toBe(48);
    expect(assignTiers([])).toEqual([]);
  });
});

describe("a bird's clip and a middle bird's bob", () => {
  it("takes a known clip and falls back to Idle", () => {
    for (const c of CLIPS) expect(clipOf(c)).toBe(c);
    expect(clipOf("Dance")).toBe("Idle");
    expect(clipOf(null)).toBe("Idle");
  });

  it("bobs gently and pecks now and then, each bird on its own phase", () => {
    const samples = Array.from({ length: 240 }, (_, i) => bob(i / 60, 0.3));
    expect(Math.max(...samples.map((s) => Math.abs(s.lift)))).toBeLessThanOrEqual(0.006);
    expect(Math.max(...samples.map((s) => s.pitch))).toBeGreaterThan(0.5);
    expect(samples.filter((s) => s.pitch === 0).length).toBeGreaterThan(samples.length / 2);
    expect(bob(1, 0.1)).not.toEqual(bob(1, 0.9));
  });
});
