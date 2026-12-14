import { describe, expect, it } from "vitest";

import { validateBrand } from "./rules";
import { planAllows } from "@/lib/plans/features";

describe("the Brand form's rules", () => {
  it("takes colours typed loosely and stores them one way", () => {
    expect(validateBrand({ primary: "1f6f43", accent: "#e0a526", theme: null })).toEqual({
      values: { primary: "#1F6F43", accent: "#E0A526", theme: null },
      errors: {},
    });
  });

  it("is Fowlex's own look with nothing set", () => {
    for (const empty of [{}, { primary: "", accent: "", theme: "" }, { primary: null, accent: null, theme: null }])
      expect(validateBrand(empty)).toEqual({ values: { primary: null, accent: null, theme: null }, errors: {} });
  });

  it("names a code that isn't a colour", () => {
    expect(validateBrand({ primary: "green" }).errors).toEqual({ primary: "Use a colour code like #1F6F43." });
    expect(validateBrand({ primary: 42 }).errors.primary).toBeDefined();
    expect(validateBrand({ primary: "#1F6F43", accent: "#12" }).errors).toEqual({
      accent: "Use a colour code like #1F6F43.",
    });
  });

  it("needs a main colour before an accent", () => {
    expect(validateBrand({ accent: "#E0A526" }).errors).toEqual({ accent: "Choose a main colour first." });
    // A wrong main colour is the one to fix first.
    expect(validateBrand({ primary: "x", accent: "#E0A526" }).errors).toEqual({
      primary: "Use a colour code like #1F6F43.",
    });
  });

  it("sets both colours from a ready theme, whatever else was sent, and refuses one that isn't there", () => {
    expect(validateBrand({ theme: "meadow", primary: "#000000" })).toEqual({
      values: { primary: "#1F6F43", accent: "#E0A526", theme: "meadow" },
      errors: {},
    });
    expect(validateBrand({ theme: "neon", primary: "#1F6F43" }).errors).toEqual({
      theme: "Choose one of the ready themes.",
    });
  });
});

describe("the plan hook", () => {
  it("lets a business use its own colours when what it may use includes them, or isn't known", () => {
    expect(planAllows(null, "branding")).toBe(true);
    expect(planAllows({}, "branding")).toBe(true);
    expect(planAllows({ features: ["branding"] }, "branding")).toBe(true);
    expect(planAllows({ features: [] }, "branding")).toBe(false);
  });
});
