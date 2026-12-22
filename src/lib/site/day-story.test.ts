import { describe, expect, it } from "vitest";

import { DAY_STOPS, dayCamera, dayLook, dayPhase, HOLD } from "./day-story";
import { LOOKS } from "@/lib/3d/look";
import { DAY } from "@/app/site/page";

const WIDE = 16 / 9;
const PHONE = 9 / 19;
/** The list's progress with hour `stop`'s step in the middle of the screen, `within` of the way to the next. */
const at = (stop: number, within = 0) => (stop + within + 0.5) / DAY_STOPS.length;

describe("a day on the farm, by scroll", () => {
  it("has a place and a light for each of the home page's hours, in order through the day", () => {
    expect(DAY_STOPS.map((s) => s.hour)).toEqual(DAY.map((d) => d.hour));
    expect(DAY_STOPS.map((s) => s.mood)).toEqual(["dawn", "noon", "golden", "night"]);
  });

  it("holds on each hour while it's read, then moves to the next", () => {
    for (let i = 0; i < DAY_STOPS.length - 1; i++) {
      expect(dayCamera(at(i), WIDE)).toEqual(DAY_STOPS[i].desktop);
      expect(dayCamera(at(i, HOLD * 0.9), WIDE)).toEqual(DAY_STOPS[i].desktop);
      expect(dayLook(at(i, HOLD / 2))).toEqual(LOOKS[DAY_STOPS[i].mood]);
      expect(dayPhase(at(i, HOLD / 2)).reading).toBe(i);
    }
    // Before the first step reaches the middle and after the last one leaves it: held at the ends.
    expect(dayCamera(0, WIDE)).toEqual(DAY_STOPS[0].desktop);
    expect(dayCamera(1, WIDE)).toEqual(DAY_STOPS[3].desktop);
    expect(dayCamera(2, WIDE)).toEqual(DAY_STOPS[3].desktop);
    expect(dayLook(1).lamps).toMatchObject({ on: true, intensity: LOOKS.night.lamps.intensity });
    expect(dayPhase(1).reading).toBe(3);
  });

  it("rises over what's between two places at the middle of a move, and lands level", () => {
    const halfway = at(1, HOLD + (1 - HOLD) / 2);
    const [a, b] = [DAY_STOPS[1].desktop, DAY_STOPS[2].desktop];
    const mid = dayCamera(halfway, WIDE);
    expect(mid.position[1]).toBeCloseTo((a.position[1] + b.position[1]) / 2 + 8);
    expect(mid.target[0]).toBeCloseTo((a.target[0] + b.target[0]) / 2);
    expect(dayPhase(halfway + 0.01).reading).toBe(2);
    // Each step forward moves the camera on, never back.
    let before = dayPhase(at(1, HOLD)).move;
    for (let w = HOLD; w <= 1; w += 0.05) {
      const now = dayPhase(at(1, Math.min(w, 0.999))).move;
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
  });

  it("frames a phone held upright with its own places", () => {
    expect(dayCamera(at(0), PHONE)).toEqual(DAY_STOPS[0].phone);
    expect(dayCamera(at(2), PHONE)).toEqual(DAY_STOPS[2].phone);
  });
});
