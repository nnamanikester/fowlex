/**
 * Puts one business's records back from a restored copy of the database (docs/restore.md):
 *
 *   yarn restore:business --from "<restored cluster's URI>" --business <businessId>            # dry run
 *   yarn restore:business --from "<restored cluster's URI>" --business <businessId> --apply    # do it
 *   ... --apply --exact   # also remove what the business made since the copy
 *
 * The live database is MONGODB_URI (from .env.local or the environment). A dry run (the default)
 * reads both and changes nothing. No other business is read or written.
 */
import { parseArgs } from "node:util";

import mongoose from "mongoose";

import { reportText, restoreBusiness } from "../src/lib/backups/restore";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Fine if the variables come from the environment instead.
}

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    business: { type: "string" },
    apply: { type: "boolean", default: false },
    exact: { type: "boolean", default: false },
  },
});

if (!values.from || !values.business) {
  console.error('Usage: yarn restore:business --from "<restored URI>" --business <businessId> [--apply] [--exact]');
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI (the live database) is not set. Add it to .env.local or pass it in the environment.");
  process.exit(1);
}
if (values.from === process.env.MONGODB_URI) {
  console.error("--from is the live database. Point it at the restored copy.");
  process.exit(1);
}

const source = new mongoose.mongo.MongoClient(values.from);
const target = new mongoose.mongo.MongoClient(process.env.MONGODB_URI);
try {
  await Promise.all([source.connect(), target.connect()]);
  const report = await restoreBusiness({
    source: source.db(),
    target: target.db(),
    businessId: values.business,
    dryRun: !values.apply,
    exact: values.exact,
  });
  console.log(reportText(report));
  if (!values.apply) console.log("Nothing was changed. Run again with --apply to put these back.");
} finally {
  await Promise.all([source.close(), target.close()]);
}
