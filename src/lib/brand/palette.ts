import {
  channels,
  contrast,
  INK,
  isHex,
  mix,
  readableOn,
  readableShade,
  TEXT_CONTRAST,
  UI_CONTRAST,
  WHITE,
} from "./colour";
import { planAllows, type PlanHolder } from "@/lib/plans/features";

/**
 * A business's own colours, and everything Fowlex works out from them: shades for fills, tints for
 * backgrounds, and text that always reads (WCAG AA). A business picks one main colour (and an
 * optional accent); it never has to think about contrast.
 *
 * With no colours set there's no palette (null), and everything keeps Fowlex's own look.
 */

/** What Settings holds: the main colour, an optional accent, and the ready theme they came from. */
export type BrandSetting = { primary: string | null; accent: string | null; theme: string | null };

export const NO_BRAND: BrandSetting = { primary: null, accent: null, theme: null };

/** Ready themes: a main colour and an accent that sit well together. */
export const THEMES = [
  { id: "meadow", name: "Meadow", primary: "#1F6F43", accent: "#E0A526" },
  { id: "harbour", name: "Harbour", primary: "#1D3F6E", accent: "#E4572E" },
  { id: "clay", name: "Clay", primary: "#9A3B26", accent: "#2F5D50" },
  { id: "plum", name: "Plum", primary: "#5B2A6E", accent: "#D98E04" },
  { id: "sunrise", name: "Sunrise", primary: "#C2410C", accent: "#0F766E" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

/** Good main colours to start from: deep enough for text, except the gold, which is for fills. */
export const PRESETS = [
  { name: "Forest", hex: "#1F6F43" },
  { name: "Leaf", hex: "#3B7D23" },
  { name: "Teal", hex: "#0F766E" },
  { name: "Navy", hex: "#1D3F6E" },
  { name: "Royal blue", hex: "#2952A3" },
  { name: "Plum", hex: "#5B2A6E" },
  { name: "Maroon", hex: "#8C1C2B" },
  { name: "Terracotta", hex: "#B4472A" },
  { name: "Gold", hex: "#E0A526" },
  { name: "Slate", hex: "#33414A" },
] as const;

/** Fowlex's surfaces the colours are checked against: the app's white and the dark theme's cards. */
const SURFACE = WHITE;
const DARK_SURFACE = "#101B20";
/** The sidebar, Fowlex charcoal in both themes. */
const NAV = "#0E212A";
const DARK_NAV = "#08151A";

/** One colour and what goes with it. */
export type Shades = {
  /** The colour as chosen: for fills, bands, rules and accents. */
  base: string;
  /** Text on the colour as a fill: white or near-black, whichever reads (WCAG). */
  ink: string;
  /** The fill a little darker (or lighter, for a very dark colour): a pressed or hovered button. */
  hover: string;
  /**
   * The colour as text on white (and on its own tint): itself when it reads there (4.5:1), else
   * the nearest darker shade that does.
   */
  text: string;
  /** Whether the colour itself can be text on white; a pale one is for fills and accents only. */
  textSafe: boolean;
  /** A deep fill white text always reads on: itself, or a darker shade of it. */
  deep: string;
  /** A soft tint behind things (selected rows, icon tiles), and a stronger one for their edges. */
  subtle: string;
  line: string;
  /** The same for the dark theme: text on the dark cards, and tints of the dark surfaces. */
  dark: { text: string; subtle: string; line: string };
};

export type Palette = { primary: Shades; accent: Shades; theme: string | null };

/** Everything that goes with one colour. */
export function shadesOf(base: string): Shades {
  const subtle = mix(base, SURFACE, 0.9);
  const darkSubtle = mix(base, DARK_SURFACE, 0.82);
  const textSafe = contrast(base, SURFACE) >= TEXT_CONTRAST;
  return {
    base,
    ink: readableOn(base),
    hover: mix(base, contrast(base, WHITE) > 12 ? WHITE : "#000000", 0.14),
    // Checked against its own tint, the darker of the two, so it reads on white too.
    text: readableShade(base, subtle),
    textSafe,
    deep: readableShade(base, WHITE),
    subtle,
    line: mix(base, SURFACE, 0.7),
    dark: { text: readableShade(base, darkSubtle), subtle: darkSubtle, line: mix(base, DARK_SURFACE, 0.6) },
  };
}

/**
 * The palette for what Settings holds, or null for Fowlex's own look: no main colour, or one that
 * isn't a colour. With no accent, the main colour is the accent too.
 */
export function brandPalette(brand: Partial<BrandSetting> | null | undefined): Palette | null {
  if (!brand || !isHex(brand.primary)) return null;
  const primary = shadesOf(brand.primary);
  return {
    primary,
    accent: isHex(brand.accent) ? shadesOf(brand.accent) : primary,
    theme: brand.theme ?? null,
  };
}

/**
 * The palette a business's pages, emails and PDFs are drawn with: its colours when its plan
 * includes them (brandColours), else null for Fowlex's own look.
 */
export function paletteFor(settings: { brand?: Partial<BrandSetting> | null } | null | undefined, business?: PlanHolder) {
  return planAllows(business, "brandColours") ? brandPalette(settings?.brand) : null;
}

/** A colour reading on the charcoal sidebar: the selected page, in the business's colour. */
const onNav = (base: string, nav: string) => readableShade(base, nav);

/**
 * The stylesheet tokens a palette sets (globals.css), light and dark. In the dashboard the business
 * colour is the accent (focus, links, icons, selected controls, the sidebar's selected page); the
 * buttons, neutrals and status colours stay Fowlex's.
 *
 * On public pages (`publicPage`) it also takes the charcoal header and selected choices, and the
 * comb-red call to action: those always carry white text, so they get the colour's deep shade.
 */
export function brandTokens(p: Palette, { publicPage = false } = {}) {
  const { primary, accent } = p;
  const light: Record<string, string> = {
    brand: channels(readableShade(primary.base, SURFACE, UI_CONTRAST)),
    "brand-fg": channels(primary.text),
    "brand-subtle": channels(primary.subtle),
    "brand-line": channels(primary.line),
    "nav-accent": channels(onNav(primary.base, NAV)),
  };
  const dark: Record<string, string> = {
    brand: channels(readableShade(primary.base, DARK_SURFACE, UI_CONTRAST)),
    "brand-fg": channels(primary.dark.text),
    "brand-subtle": channels(primary.dark.subtle),
    "brand-line": channels(primary.dark.line),
    "nav-accent": channels(onNav(primary.base, DARK_NAV)),
  };
  if (publicPage) {
    const header = primary.deep;
    const extra = {
      charcoal: channels(header),
      "charcoal-mid": channels(mix(header, WHITE, 0.08)),
      comb: channels(accent.deep),
      // A figure in the header (how many birds are ready): the accent, lightened until it reads.
      "comb-on-dark": channels(readableShade(accent === primary ? mix(header, WHITE, 0.6) : accent.base, header)),
    };
    Object.assign(light, extra);
    Object.assign(dark, extra);
  }
  return { light, dark };
}

/**
 * The tokens as CSS, to follow globals.css: plain rules beat its layered ones, and the dark rules
 * come after the light. Only "#RRGGBB" colours ever reach it, so it can go straight into a page.
 */
export function brandCss(p: Palette | null, options?: { publicPage?: boolean }) {
  if (!p) return "";
  const { light, dark } = brandTokens(p, options);
  const rules = (t: Record<string, string>) =>
    Object.entries(t)
      .map(([k, v]) => `--${k}:${v};`)
      .join("");
  return `:root{${rules(light)}}.dark{${rules(dark)}}`;
}

/** The colours an email is drawn with (emails/layout.ts), Fowlex's when there's no palette. */
export function emailColours(p: Palette | null) {
  if (!p)
    return {
      band: "#BA2234",
      button: INK,
      buttonInk: WHITE,
      link: "#245A6E",
      darkLink: null as string | null,
      bullet: "#BA2234",
    };
  return {
    band: p.primary.base,
    button: p.primary.base,
    buttonInk: p.primary.ink,
    link: p.primary.text,
    darkLink: p.primary.dark.text,
    bullet: p.accent.base,
  };
}
