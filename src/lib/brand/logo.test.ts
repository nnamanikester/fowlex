import { describe, expect, it } from "vitest";

import { dominantColour } from "./logo";

/** RGBA pixels: `n` of each colour given. */
function pixels(...parts: [rgba: [number, number, number, number], n: number][]) {
  const out: number[] = [];
  for (const [rgba, n] of parts) for (let i = 0; i < n; i++) out.push(...rgba);
  return new Uint8ClampedArray(out);
}

describe("the colour a logo suggests", () => {
  it("is its most common colourful one, past the white paper, black outline and transparent edges", () => {
    const logo = pixels(
      [[255, 255, 255, 255], 500], // the paper
      [[0, 0, 0, 255], 300], // the outline
      [[31, 111, 67, 0], 400], // invisible
      [[128, 128, 128, 255], 200], // grey shadow
      [[31, 111, 67, 255], 120], // the green
      [[224, 165, 38, 255], 60], // a gold detail
    );
    expect(dominantColour(logo)).toBe("#1F6F43");
  });

  it("averages similar shades, so a gradient gives its middle", () => {
    expect(dominantColour(pixels([[33, 112, 66, 255], 10], [[35, 114, 68, 255], 10]))).toBe("#227143");
  });

  it("is none for a black-and-white logo, an empty one or no pixels, so the form offers the presets", () => {
    expect(dominantColour(pixels([[255, 255, 255, 255], 50], [[0, 0, 0, 255], 50], [[90, 90, 90, 255], 5]))).toBeNull();
    expect(dominantColour(pixels([[31, 111, 67, 0], 50]))).toBeNull();
    expect(dominantColour([])).toBeNull();
  });
});
