import { describe, expect, it } from "vitest";

import {
  channels,
  contrast,
  INK,
  isHex,
  luminance,
  mix,
  normaliseHex,
  readableOn,
  readableShade,
  toHex,
  toHsl,
  toRgb,
  WHITE,
} from "./colour";

describe("colour codes", () => {
  it("takes what people type, and stores it one way", () => {
    expect(normaliseHex("1f6f43")).toBe("#1F6F43");
    expect(normaliseHex(" #1F6F43 ")).toBe("#1F6F43");
    expect(normaliseHex("#1f6")).toBe("#11FF66");
    expect(normaliseHex("#1F6F4")).toBeNull();
    expect(normaliseHex("green")).toBeNull();
    expect(normaliseHex("")).toBeNull();
    expect(normaliseHex(null)).toBeNull();
    expect(isHex("#1F6F43")).toBe(true);
    expect(isHex("#1f6f43")).toBe(false);
    expect(isHex(42)).toBe(false);
  });

  it("turns codes into channels and back, clamping what's out of range", () => {
    expect(toRgb("#1F6F43")).toEqual([31, 111, 67]);
    expect(toHex([31, 111, 67])).toBe("#1F6F43");
    expect(toHex([-5, 300, 127.6])).toBe("#00FF80");
    expect(channels("#1F6F43")).toBe("31 111 67");
  });

  it("mixes two colours", () => {
    expect(mix("#000000", WHITE, 0)).toBe("#000000");
    expect(mix("#000000", WHITE, 1)).toBe(WHITE);
    expect(mix("#000000", WHITE, 0.5)).toBe("#808080");
  });

  it("reads hue, saturation and lightness", () => {
    expect(toHsl("#808080")).toEqual([0, 0, expect.closeTo(0.5, 2)]);
    expect(toHsl("#FF0000")).toEqual([0, 1, 0.5]);
    expect(toHsl("#00FF00")[0]).toBe(120);
    expect(toHsl("#0000FF")[0]).toBe(240);
    expect(toHsl("#FF00FF")[0]).toBe(300);
    expect(toHsl("#CCFFCC")[1]).toBeCloseTo(1);
  });
});

describe("WCAG contrast", () => {
  it("matches the published figures", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance(WHITE)).toBe(1);
    expect(contrast("#000000", WHITE)).toBe(21);
    expect(contrast(WHITE, "#000000")).toBe(21);
    expect(contrast("#777777", WHITE)).toBeCloseTo(4.48, 2);
    expect(contrast("#767676", WHITE)).toBeCloseTo(4.54, 2);
    expect(contrast("#1F6F43", "#1F6F43")).toBe(1);
  });

  it("puts white on deep colours and near-black on pale ones", () => {
    expect(readableOn("#1F6F43")).toBe(WHITE);
    expect(readableOn("#0E212A")).toBe(WHITE);
    expect(readableOn("#E0A526")).toBe(INK);
    expect(readableOn("#FFF4CC")).toBe(INK);
    // A mid grey: black reads a touch better than white, and Fowlex's softer ink wouldn't reach 4.5:1.
    expect(readableOn("#777777")).toBe("#000000");
    // Whichever is picked reads at least as well as the other.
    for (const c of ["#767676", "#2952A3", "#C2410C", "#0F766E"])
      expect(contrast(readableOn(c), c)).toBeGreaterThanOrEqual(contrast(readableOn(c) === WHITE ? INK : WHITE, c));
  });

  it("finds the nearest shade that reads, darker on light backgrounds and lighter on dark ones", () => {
    // Already reads: unchanged.
    expect(readableShade("#1F6F43", WHITE)).toBe("#1F6F43");
    const gold = readableShade("#E0A526", WHITE);
    expect(contrast(gold, WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(gold)).toBeLessThan(luminance("#E0A526"));
    const onDark = readableShade("#1D3F6E", "#101B20");
    expect(contrast(onDark, "#101B20")).toBeGreaterThanOrEqual(4.5);
    expect(luminance(onDark)).toBeGreaterThan(luminance("#1D3F6E"));
    expect(contrast(readableShade("#E0A526", WHITE, 3), WHITE)).toBeGreaterThanOrEqual(3);
    // More than any shade can give: as far as it goes.
    expect(readableShade("#E0A526", "#808080", 21)).toBe("#000000");
  });
});
