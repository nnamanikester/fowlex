import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md holds only the rules for working on Fowlex; how each part works lives in docs/.
const root = join(__dirname, "..");
const claude = readFileSync(join(root, "CLAUDE.md"), "utf8");

describe("CLAUDE.md", () => {
  it("stays short: rules only", () => {
    expect(claude.length).toBeLessThan(16_000);
  });

  it("points only to docs that exist", () => {
    const paths = [...new Set(claude.match(/docs\/[\w./-]+\.md/g) ?? [])];
    expect(paths.length).toBeGreaterThan(0);
    const missing = paths.filter((path) => !existsSync(join(root, path)));
    expect(missing).toEqual([]);
  });

  it("is listed in full in docs/README.md", () => {
    const readme = readFileSync(join(root, "docs", "README.md"), "utf8");
    const paths = [...new Set(claude.match(/docs\/[\w./-]+\.md/g) ?? [])]
      .map((path) => path.slice("docs/".length))
      .filter((path) => path !== "README.md");
    expect(paths.filter((path) => !readme.includes(`](${path})`))).toEqual([]);
  });
});
