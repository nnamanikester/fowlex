import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  CORE_FEATURES,
  FEATURE_KEYS,
  FEATURES,
  isFeature,
  isLimit,
  LIMIT_KEYS,
  LIMITS,
  planAllows,
  UNLIMITED,
} from "./features";

/** Every source file of the app, tests and this catalog aside. */
function sources(dir = path.join(process.cwd(), "src")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/**
 * The ways the app names a feature or a limit: requireFeature("payroll"), requireLimit("farms"),
 * requireSessionWith("contracts"), hasFeature(id, "hatchery"),
 * planAllows(x, "branding"), allows(x, "hatchery"), <RequireFeature feature="contracts">,
 * `feature: "analytics"` in a nav item.
 */
const FEATURE_NAMES = [
  /\b(?:requireFeatureOrPaused|requireFeature|requireSessionWith|planAllows|allows|hasFeature|featureLocked)\(\s*(?:[^,()"'`]+,\s*)?["'`]([A-Za-z_]+)["'`]/g,
  /\bfeature=["']([A-Za-z_]+)["']/g,
  /\bfeature:\s*["']([A-Za-z_]+)["']/g,
];
const LIMIT_NAMES = [/\b(?:requireLimit|limitReached)\(\s*(?:[^,()"'`]+,\s*)?["'`]([A-Za-z_]+)["'`]/g];

const named = (patterns: RegExp[]) =>
  sources().flatMap((file) => {
    const text = readFileSync(file, "utf8");
    return patterns.flatMap((p) =>
      [...text.matchAll(p)].map((m) => ({ key: m[1], file: path.relative(process.cwd(), file) })),
    );
  });

describe("the feature catalog", () => {
  it("names every feature the app checks", () => {
    const unknown = named(FEATURE_NAMES).filter(({ key }) => !isFeature(key));
    expect(unknown).toEqual([]);
  });

  it("names every limit the app checks", () => {
    const unknown = named(LIMIT_NAMES).filter(({ key }) => !isLimit(key));
    expect(unknown).toEqual([]);
  });

  it("finds the checks it scans for (the scan itself works)", () => {
    expect(named(FEATURE_NAMES).map((n) => n.key)).toContain("branding");
  });

  it("gives every feature and limit a plain label and one line on what it does", () => {
    for (const { label, description } of [...Object.values(FEATURES), ...Object.values(LIMITS)]) {
      expect(label.length).toBeGreaterThan(2);
      expect(description).toMatch(/^[A-Z].*\.$/);
    }
    expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length);
  });

  it("keeps broilers, stock, expenses, sales, invoices and reports in every plan", () => {
    expect(CORE_FEATURES).toEqual(["broilers", "stock", "expenses", "sales", "invoices", "reports"]);
  });

  it("counts farms, the team, houses and active batches, none of them limited by default", () => {
    expect(LIMIT_KEYS).toEqual(["farms", "team", "houses", "active_batches"]);
    expect(Object.values(UNLIMITED).every((v) => v === null)).toBe(true);
  });

  it("knows its own keys", () => {
    expect(isFeature("payroll")).toBe(true);
    expect(isFeature("payrol")).toBe(false);
    expect(isFeature(7)).toBe(false);
    expect(isLimit("houses")).toBe(true);
    expect(isLimit("payroll")).toBe(false);
  });

  it("allows core features always, and the rest when they're included", () => {
    expect(planAllows({ features: [] }, "sales")).toBe(true);
    expect(planAllows({ features: [] }, "payroll")).toBe(false);
    expect(planAllows({ features: ["payroll"] }, "payroll")).toBe(true);
    expect(planAllows(undefined, "payroll")).toBe(true);
  });
});
