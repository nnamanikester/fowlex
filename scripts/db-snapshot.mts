/**
 * Writes what the database holds (live records per collection, the money in the books) as JSON,
 * or checks it against an earlier one: run it before and after a production deploy, so a migration
 * is seen to have changed nothing it shouldn't. See docs/migration.md.
 *
 *   yarn db:snapshot > before.json
 *   yarn db:snapshot --compare before.json   # exits 1, listing the differences, if any
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import mongoose from "mongoose";

import { compareSnapshots, type Snapshot, takeSnapshot } from "../src/lib/migrations/snapshot";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fine when the variables come from the environment.
}

const { values } = parseArgs({ options: { compare: { type: "string" } } });
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20_000 });
const now = await takeSnapshot();
await mongoose.disconnect();

if (!values.compare) {
  console.log(JSON.stringify(now, null, 2));
} else {
  const before = JSON.parse(readFileSync(values.compare, "utf8")) as Snapshot;
  const problems = compareSnapshots(before, now);
  if (problems.length) {
    console.error(`Differences since ${before.takenAt}:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`Nothing changed that shouldn't have since ${before.takenAt}.`);
}
