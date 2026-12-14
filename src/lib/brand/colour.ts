/**
 * Colour arithmetic for a business's own colours: parsing, mixing and WCAG contrast. Pure, and safe
 * in the browser (the Brand form's preview) as well as on the server (emails, PDFs, pages).
 *
 * Every colour is an upper-case "#RRGGBB" string.
 */

export type Rgb = [number, number, number];

export const WHITE = "#FFFFFF";
export const BLACK = "#000000";
/** Fowlex charcoal: the "black" text sits in, darker than any body text and softer than #000. */
export const INK = "#0E212A";
/** WCAG AA for body text. */
export const TEXT_CONTRAST = 4.5;
/** WCAG AA for large text, icons and the edges of controls. */
export const UI_CONTRAST = 3;

const HEX = /^#[0-9A-F]{6}$/;

/** Whether this is a colour as stored: "#1F6F43". */
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/**
 * What someone typed, as a stored colour: "1f6f43", "#1F6F43" and "#1f6" are all fine. Null when
 * it isn't a colour.
 */
export function normaliseHex(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  let v = input.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(v)) v = [...v].map((c) => c + c).join("");
  return /^[0-9A-F]{6}$/.test(v) ? `#${v}` : null;
}

export const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

export const toHex = (rgb: Rgb) =>
  `#${rgb
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;

/** "31 111 67": the form the stylesheet's tokens take, so Tailwind's opacity modifiers work. */
export const channels = (hex: string) => toRgb(hex).join(" ");

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `a` moved `amount` (0 to 1) of the way towards `b`. */
export function mix(a: string, b: string, amount: number) {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * amount) as Rgb);
}

/**
 * The text that reads on a fill: white or black, whichever contrasts more (one always reaches
 * 4.5:1). Black is Fowlex's near-black ink where that reads too.
 */
export function readableOn(fill: string) {
  if (contrast(WHITE, fill) >= contrast(BLACK, fill)) return WHITE;
  return contrast(INK, fill) >= TEXT_CONTRAST ? INK : BLACK;
}

/**
 * The colour, moved towards black (on light backgrounds) or white (on dark ones) in small steps
 * until it reaches `min` contrast with `bg`: the nearest shade of it that reads there. The colour
 * itself when it already does.
 */
export function readableShade(colour: string, bg: string, min = TEXT_CONTRAST) {
  const towards = luminance(bg) > 0.18 ? BLACK : WHITE;
  for (let step = 0; step <= 50; step++) {
    const shade = mix(colour, towards, step / 50);
    if (contrast(shade, bg) >= min) return shade;
  }
  // Black on a light background, or white on a dark one, always reaches AA; a stricter ask may not.
  return towards;
}

/** Hue (0 to 360), saturation and lightness (0 to 1). */
export function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
