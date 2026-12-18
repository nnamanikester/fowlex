/**
 * Fails when a GLB under public/3d is over its size or triangle budget (src/lib/3d/budget.ts).
 * Runs in CI; see docs/marketing-3d.md.
 *
 *   yarn 3d:budget                      # every GLB under public/3d
 *   yarn 3d:budget public/3d/farm.glb   # just these (paths under public/3d)
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { checkAll, summarise } from "../../src/lib/3d/budget";

const ROOT = resolve("public/3d");

async function glbsUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map((e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return glbsUnder(path);
      return e.name.endsWith(".glb") ? [path] : [];
    }),
  );
  return found.flat().sort();
}

const asked = process.argv.slice(2).map((p) => resolve(p));
const paths = asked.length ? asked : await glbsUnder(ROOT);
const files = await Promise.all(
  paths.map(async (path) => ({ path: relative(ROOT, path), bytes: new Uint8Array(await readFile(path)) })),
);

const result = checkAll(files);
console.log(summarise(result));
if (!result.ok) process.exit(1);
