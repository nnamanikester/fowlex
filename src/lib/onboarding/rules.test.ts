import { describe, expect, it } from "vitest";

import { farmKind, firstName, isEmail, progressOf, SIGNUP_SCREENS } from "./rules";

describe("progress", () => {
  it("counts sections, not screens, and starts already moving", () => {
    expect(progressOf("welcome", SIGNUP_SCREENS)).toMatchObject({ section: "You", index: 0, share: 0.04 });
    expect(progressOf("email", SIGNUP_SCREENS)).toMatchObject({ section: "You", index: 0, share: 0.1 });
    expect(progressOf("business", SIGNUP_SCREENS)).toMatchObject({ section: "Your business", index: 1, share: 0.2 });
    expect(progressOf("plan", SIGNUP_SCREENS)).toMatchObject({ section: "Your business", share: 0.35 });
  });

  it("treats a screen it doesn't know as the start", () => {
    expect(progressOf("nowhere", SIGNUP_SCREENS)).toEqual({ section: "You", index: 0, share: 0.04 });
    // A screen of a section with nothing else listed: the start of that section.
    expect(progressOf("business", [])).toMatchObject({ index: 1, share: 0.2 });
  });
});

describe("words", () => {
  it("reads a first name and an email", () => {
    expect(firstName("  Ada   Obi ")).toBe("Ada");
    expect(isEmail(" ada@gmail.com ")).toBe(true);
    expect(isEmail("ada@")).toBe(false);
  });

  it("names the kind of farm for what it keeps", () => {
    expect(farmKind(["broilers", "layers"])).toBe("broiler and layer");
    expect(farmKind(["hatchery", "broilers", "layers"])).toBe("broiler, layer and hatchery");
    expect(farmKind(["layers"])).toBe("layer");
    expect(farmKind([])).toBe("poultry");
  });
});
