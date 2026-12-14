import { normaliseHex } from "./colour";
import { type BrandSetting, THEMES } from "./palette";

export type BrandErrors = Partial<Record<keyof BrandSetting, string>>;

/**
 * Checks the Brand form, shared by the form and the server. Colours may be typed loosely ("1f6f43",
 * "#1f6"); the values come back as stored ("#1F6F43"). A ready theme sets both its colours. No main
 * colour means Fowlex's own look, so an accent needs one.
 */
export function validateBrand(input: Partial<Record<keyof BrandSetting, unknown>>): {
  values: BrandSetting;
  errors: BrandErrors;
} {
  const errors: BrandErrors = {};
  const colour = (key: "primary" | "accent") => {
    const v = input[key];
    if (v === null || v === undefined || v === "") return null;
    const hex = typeof v === "string" ? normaliseHex(v) : null;
    if (!hex) errors[key] = "Use a colour code like #1F6F43.";
    return hex;
  };
  const theme = input.theme === null || input.theme === undefined || input.theme === "" ? null : input.theme;
  const ready = THEMES.find((t) => t.id === theme);
  if (theme !== null && !ready) errors.theme = "Choose one of the ready themes.";
  if (ready) return { values: { primary: ready.primary, accent: ready.accent, theme: ready.id }, errors };

  const primary = colour("primary");
  const accent = colour("accent");
  if (accent && !primary && !errors.primary) errors.accent = "Choose a main colour first.";
  return { values: { primary, accent: primary ? accent : null, theme: null }, errors };
}
