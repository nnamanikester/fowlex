/**
 * The app on a fresh in-memory MongoDB holding Sunrise Poultry, the demo farm the marketing site's
 * screens are taken from (src/test/demo-farm.ts). Live mode with a placeholder key (nothing here
 * calls Paystack), so no test-mode banner shows. Sign in as adaeze@sunrise.test.
 *
 *   yarn demo            # then, in another terminal: yarn demo:shots
 */
import { spawn } from "node:child_process";

import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";

import { helpGuidesMigration } from "../../src/lib/migrations/2026-12-28-help-guides";
import { plansMigration } from "../../src/lib/migrations/2026-12-21-plans";
import { subscriptionsMigration } from "../../src/lib/migrations/2026-12-22-subscriptions";
import { ensureIndexes } from "../../src/models/index";
import { DEMO_OWNER, seedDemoFarm } from "../../src/test/demo-farm";

const PORT = process.env.DEMO_PORT ?? "3108";
const LIVE_KEY = "sk_live_demo_placeholder_never_used";
process.env.PAYSTACK_SECRET_KEY = LIVE_KEY;
delete process.env.PAYSTACK_SIMULATE;

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
const uri = replSet.getUri("fowlex-demo");
process.env.MONGODB_URI = uri;
await mongoose.connect(uri);
await ensureIndexes();
await seedDemoFarm();
await plansMigration.up({ dryRun: false, log: () => {} });
await subscriptionsMigration.up({ dryRun: false, log: () => {} });
await helpGuidesMigration.up({ dryRun: false, log: () => {} });
await mongoose.disconnect();
console.log(`\nSunrise Poultry is ready: ${DEMO_OWNER.email} / ${DEMO_OWNER.password} on port ${PORT}\n`);

const app = spawn("npx", ["next", "dev", "--port", PORT], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_OPTIONS: "",
    MONGODB_URI: uri,
    JWT_SECRET: "demo-only-secret-that-is-long-enough-for-hs256",
    ADMIN_TOTP_KEY: Buffer.alloc(32, 7).toString("base64"),
    // No dev badge over the screens; nothing sent anywhere.
    PLAYWRIGHT: "1",
    RESEND_API_KEY: "",
    PAYSTACK_SECRET_KEY: LIVE_KEY,
    PAYSTACK_SIMULATE: "",
    BLOB_READ_WRITE_TOKEN: "",
    UPLOADS_LOCAL: "1",
    CRON_SECRET: "demo-cron-secret",
  },
});
const stop = async () => {
  app.kill("SIGTERM");
  await replSet.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
