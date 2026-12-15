import { describe, expect, it } from "vitest";

import { returnPath } from "./payments";

describe("where Paystack sends an owner back", () => {
  it("is the billing page or setup, and nowhere else", () => {
    expect(returnPath("/setup")).toBe("/setup");
    expect(returnPath("/settings/billing")).toBe("/settings/billing");
    expect(returnPath("https://evil.example")).toBe("/settings/billing");
    expect(returnPath("//evil.example")).toBe("/settings/billing");
    expect(returnPath(undefined)).toBe("/settings/billing");
  });
});
