import { afterEach, describe, expect, it, vi } from "vitest";

import { channels, contrast, INK, WHITE } from "./colour";
import { brandCss, brandPalette, brandTokens, emailColours, paletteFor, PRESETS, shadesOf, THEMES } from "./palette";
import * as features from "@/lib/plans/features";

const DEEP_GREEN = "#1F6F43";
const GOLD = "#E0A526";
const rgb = (channelText: string) =>
  `#${channelText
    .split(" ")
    .map((n) => Number(n).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

afterEach(() => vi.restoreAllMocks());

describe("the shades of one colour", () => {
  it("keeps a deep colour as it is for text, with white on it", () => {
    const s = shadesOf(DEEP_GREEN);
    expect(s).toMatchObject({ base: DEEP_GREEN, ink: WHITE, text: DEEP_GREEN, textSafe: true, deep: DEEP_GREEN });
    expect(contrast(s.text, s.subtle)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps a pale colour for fills only: near-black on it, and a darker shade for text", () => {
    const s = shadesOf(GOLD);
    expect(s.textSafe).toBe(false);
    expect(s.ink).toBe(INK);
    expect(s.text).not.toBe(GOLD);
    expect(contrast(s.text, WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(s.deep, WHITE)).toBeGreaterThanOrEqual(4.5);
  });

  it("makes light tints, a hover a step darker (lighter for near-black), and dark-theme text that reads", () => {
    const s = shadesOf(DEEP_GREEN);
    expect(contrast(s.subtle, WHITE)).toBeLessThan(1.2);
    expect(contrast(s.line, WHITE)).toBeLessThan(2);
    expect(contrast(s.hover, WHITE)).toBeGreaterThan(contrast(DEEP_GREEN, WHITE));
    expect(contrast(shadesOf("#050505").hover, WHITE)).toBeLessThan(contrast("#050505", WHITE));
    expect(contrast(s.dark.text, "#101B20")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(s.dark.text, s.dark.subtle)).toBeGreaterThanOrEqual(4.5);
  });

  it("gives every colour readable text, on its own fill, on white and in the dark theme", () => {
    // A sweep across hues and lightness: Fowlex never makes unreadable text, whatever is chosen.
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
          const s = shadesOf(hex);
          expect(contrast(s.ink, s.base)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(s.text, WHITE)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(s.text, s.subtle)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(WHITE, s.deep)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(s.dark.text, s.dark.subtle)).toBeGreaterThanOrEqual(4.5);
          expect(s.textSafe).toBe(contrast(hex, WHITE) >= 4.5);
        }
  });
});

describe("the palette", () => {
  it("is none without a main colour, or with one that isn't a colour: Fowlex's own look", () => {
    expect(brandPalette(null)).toBeNull();
    expect(brandPalette(undefined)).toBeNull();
    expect(brandPalette({ primary: null, accent: GOLD })).toBeNull();
    expect(brandPalette({ primary: "green" })).toBeNull();
  });

  it("uses the main colour as the accent when there's none", () => {
    const p = brandPalette({ primary: DEEP_GREEN, accent: null })!;
    expect(p.accent).toBe(p.primary);
    expect(p.theme).toBeNull();
    const themed = brandPalette({ primary: DEEP_GREEN, accent: GOLD, theme: "meadow" })!;
    expect(themed.accent.base).toBe(GOLD);
    expect(themed.theme).toBe("meadow");
  });

  it("offers ready themes and presets that are real colours, the presets mostly deep enough for text", () => {
    for (const t of THEMES) expect(brandPalette(t)).not.toBeNull();
    const pale = PRESETS.filter((p) => !shadesOf(p.hex).textSafe).map((p) => p.name);
    expect(pale).toEqual(["Gold"]);
  });

  it("is left out when the business's plan doesn't include its own colours", () => {
    expect(paletteFor({ brand: { primary: DEEP_GREEN } })?.primary.base).toBe(DEEP_GREEN);
    expect(paletteFor(null)).toBeNull();
    vi.spyOn(features, "planAllows").mockReturnValue(false);
    expect(paletteFor({ brand: { primary: DEEP_GREEN } })).toBeNull();
  });
});

describe("the stylesheet tokens", () => {
  it("make the colour the dashboard's accent, readable in both themes, and leave buttons and statuses alone", () => {
    const { light, dark } = brandTokens(brandPalette({ primary: GOLD })!);
    expect(Object.keys(light).sort()).toEqual(["brand", "brand-fg", "brand-line", "brand-subtle", "nav-accent"]);
    expect(contrast(rgb(light["brand-fg"]), rgb(light["brand-subtle"]))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(light.brand), WHITE)).toBeGreaterThanOrEqual(3);
    expect(contrast(rgb(light["nav-accent"]), "#0E212A")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(dark["brand-fg"]), rgb(dark["brand-subtle"]))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(dark["nav-accent"]), "#08151A")).toBeGreaterThanOrEqual(4.5);
  });

  it("on public pages, give the header and the call to action fills that white text reads on", () => {
    const { light, dark } = brandTokens(brandPalette({ primary: GOLD, accent: "#FFD6E0" })!, { publicPage: true });
    expect(contrast(WHITE, rgb(light.charcoal))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(WHITE, rgb(light.comb))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(light["comb-on-dark"]), rgb(light.charcoal))).toBeGreaterThanOrEqual(4.5);
    expect(dark.charcoal).toBe(light.charcoal);
    // A deep green with no accent: the header is the green itself.
    const green = brandTokens(brandPalette({ primary: DEEP_GREEN })!, { publicPage: true }).light;
    expect(green.charcoal).toBe(channels(DEEP_GREEN));
    expect(contrast(rgb(green["comb-on-dark"]), DEEP_GREEN)).toBeGreaterThanOrEqual(4.5);
  });

  it("are CSS after globals.css, light then dark, and nothing at all without colours", () => {
    expect(brandCss(null)).toBe("");
    const css = brandCss(brandPalette({ primary: DEEP_GREEN }));
    expect(css).toMatch(/^:root\{--brand:[\d ]+;.*\}\.dark\{--brand:.*\}$/);
    expect(css).toContain(`--brand-fg:${channels(DEEP_GREEN)};`);
    expect(css).not.toContain("--charcoal");
    expect(brandCss(brandPalette({ primary: DEEP_GREEN }), { publicPage: true })).toContain("--charcoal:31 111 67;");
  });
});

describe("email colours", () => {
  it("are Fowlex's without a palette", () => {
    expect(emailColours(null)).toEqual({
      band: "#BA2234",
      button: INK,
      buttonInk: WHITE,
      link: "#245A6E",
      darkLink: null,
      bullet: "#BA2234",
    });
  });

  it("are the business's, with text on the button that reads", () => {
    const e = emailColours(brandPalette({ primary: GOLD, accent: DEEP_GREEN }));
    expect(e).toMatchObject({ band: GOLD, button: GOLD, buttonInk: INK, bullet: DEEP_GREEN });
    expect(contrast(e.link, WHITE)).toBeGreaterThanOrEqual(4.5);
  });
});
