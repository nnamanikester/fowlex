import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A folder of one-thing-a-file modules with an index: the files its index.ts doesn't reach, through
 * its own imports and those of the files it imports. Tests and the index itself don't count.
 */
export function filesOutsideIndex(dir: string): string[] {
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.") && !/^index\.tsx?$/.test(f));
  const fileOf = (spec: string) =>
    [".ts", ".tsx"].map((ext) => spec.slice(2) + ext).find((f) => existsSync(join(dir, f)));
  const reached = new Set<string>();
  const walk = (file: string) => {
    const text = readFileSync(join(dir, file), "utf8");
    for (const [, spec] of text.matchAll(/from "(\.\/[^"]+)"/g)) {
      const next = fileOf(spec);
      if (next && !reached.has(next)) {
        reached.add(next);
        walk(next);
      }
    }
  };
  walk(existsSync(join(dir, "index.ts")) ? "index.ts" : "index.tsx");
  return files.filter((f) => !reached.has(f));
}
