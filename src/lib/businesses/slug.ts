// Safe for the browser: string work only.

/** The longest slug: short enough for a link someone reads out, long enough to stay recognisable. */
export const SLUG_MAX = 40;

/**
 * A business's name as it goes in a link: lower case, a–z and 0–9 joined by single hyphens, accents
 * dropped ("Ọ̀ṣun Agro & Sons" → "osun-agro-sons"). Empty when nothing usable is left.
 */
export function slugify(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}
