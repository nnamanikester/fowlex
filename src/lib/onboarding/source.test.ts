import { describe, expect, it } from "vitest";

import { sourceFromParams, sourceOf } from "./source";

describe("where a sign-up came from", () => {
  it("keeps only the five campaign tags, trimmed and at most 100 characters", () => {
    expect(
      sourceOf({
        utm_source: " facebook ",
        utm_medium: "cpc",
        utm_campaign: "x".repeat(150),
        email: "a@b.c",
        utm_term: 7,
      }),
    ).toEqual({ utm_source: "facebook", utm_medium: "cpc", utm_campaign: "x".repeat(100) });
  });

  it("is nothing when nothing was there", () => {
    for (const input of [null, undefined, "utm_source=x", 5, {}, { utm_source: "  " }])
      expect(sourceOf(input)).toBeNull();
  });

  it("reads an address's query or a page's search params", () => {
    expect(sourceFromParams(new URLSearchParams("utm_source=whatsapp&utm_campaign=launch&plan=growth"))).toEqual({
      utm_source: "whatsapp",
      utm_campaign: "launch",
    });
    expect(sourceFromParams({ utm_source: ["instagram", "x"], utm_medium: undefined, plan: "growth" })).toEqual({
      utm_source: "instagram",
    });
    expect(sourceFromParams(new URLSearchParams("plan=growth"))).toBeNull();
  });
});
