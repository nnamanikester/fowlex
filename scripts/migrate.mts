/**
 * Runs the data migrations this database hasn't had (src/lib/migrations), in order. Runs on every
 * Vercel deploy (the vercel-build script), before indexes are built.
 *
 *   yarn db:migrate             # run them
 *   yarn db:migrate --dry-run   # say what each would change, change nothing
 */
import { parseArgs } from "node:util";

import mongoose from "mongoose";

import { MIGRATIONS } from "../src/lib/migrations/index";
import { runMigrations } from "../src/lib/migrations/runner";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fine on Vercel: the variables come from the environment.
}

const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false } } });

if (!process.env.MONGODB_URI) {
  console.warn("MONGODB_URI is not set: skipping migrations. Set it for this environment in Vercel.");
  process.exit(0);
}

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20_000 });
try {
  const outcomes = await runMigrations(MIGRATIONS, { dryRun: values["dry-run"], log: (line) => console.log(line) });
  for (const o of outcomes) console.log(`${o.id}: ${o.status}${o.result ? ` ${JSON.stringify(o.result)}` : ""}`);
} finally {
  await mongoose.disconnect();
}
