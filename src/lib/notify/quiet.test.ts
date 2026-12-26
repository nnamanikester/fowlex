import { describe, expect, it } from "vitest";

import { inQuietHours, minutesIn, minutesOf } from "./quiet";

// 20:30 UTC is 21:30 in Lagos (UTC+1).
const at = (iso: string) => new Date(iso);

describe("quiet hours", () => {
  it("reads times and the time of day in the business's own zone", () => {
    expect(minutesOf("21:00")).toBe(1260);
    expect(minutesOf("7:00")).toBeNull();
    expect(minutesOf("24:00")).toBeNull();
    expect(minutesIn(at("2026-12-22T20:30:00Z"), "Africa/Lagos")).toBe(21 * 60 + 30);
  });

  it("holds notifications back overnight, across midnight", () => {
    const quiet = (iso: string) => inQuietHours(at(iso), "Africa/Lagos", "21:00", "06:00");
    expect(quiet("2026-12-22T20:30:00Z")).toBe(true); // 21:30
    expect(quiet("2026-12-23T04:59:00Z")).toBe(true); // 05:59
    expect(quiet("2026-12-23T05:00:00Z")).toBe(false); // 06:00
    expect(quiet("2026-12-22T19:59:00Z")).toBe(false); // 20:59
  });

  it("works within a day too, and is none when both times match or one is bad", () => {
    expect(inQuietHours(at("2026-12-22T12:30:00Z"), "Africa/Lagos", "13:00", "14:00")).toBe(true);
    expect(inQuietHours(at("2026-12-22T14:30:00Z"), "Africa/Lagos", "13:00", "14:00")).toBe(false);
    expect(inQuietHours(at("2026-12-22T20:30:00Z"), "Africa/Lagos", "21:00", "21:00")).toBe(false);
    expect(inQuietHours(at("2026-12-22T20:30:00Z"), "Africa/Lagos", "late", "06:00")).toBe(false);
  });
});
