/**
 * The app the e2e tests run against: a fresh in-memory MongoDB (a replica set, like Atlas) seeded
 * with a farm and one person per role, then the Next.js command given after `--`, pointed at it.
 *
 *   tsx e2e/server.mts -- npx next dev --port 3108
 */
import { spawn } from "node:child_process";

import bcrypt from "bcryptjs";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";

import { E2E_BATCHES, E2E_HOUSES, E2E_PASSWORD, E2E_STAFF, E2E_USERS } from "./users";
import { createBusiness, createFarm } from "../src/lib/businesses/service";
import { plansMigration } from "../src/lib/migrations/2026-12-21-plans";
import { subscriptionsMigration } from "../src/lib/migrations/2026-12-22-subscriptions";
import { helpGuidesMigration } from "../src/lib/migrations/2026-12-28-help-guides";
import { AccountModel } from "../src/models/account";
import { BatchModel } from "../src/models/batch";
import { CounterModel } from "../src/models/counter";
import { CustomerModel } from "../src/models/customer";
import { HouseModel } from "../src/models/house";
import { PlatformUserModel } from "../src/models/platform-user";
import { ensureIndexes } from "../src/models/index";
import { UserModel } from "../src/models/user";

const command = process.argv.slice(process.argv.indexOf("--") + 1);

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
const uri = replSet.getUri("fowlex-e2e");

await mongoose.connect(uri);
// Every model's indexes, as a deploy builds them (production doesn't build indexes at runtime).
await ensureIndexes();
const business = await createBusiness({ name: "Fowlex Farms" });
const farm = await createFarm(business._id, { name: "Fowlex Farms" });
// The plans, as a deploy seeds them: the business was there first, so it's on Pro (everything).
await plansMigration.up({ dryRun: false, log: () => {} });
// And billing, as a deploy starts it: active on Pro, monthly, with a 100% deal until changed.
await subscriptionsMigration.up({ dryRun: false, log: () => {} });
// The help centre's first guides, as a deploy seeds them.
await helpGuidesMigration.up({ dryRun: false, log: () => {} });
const passwordHash = await bcrypt.hash(E2E_PASSWORD, 4); // Low cost: test data only.
// Each person: one login (Account) and a membership of the business, on every farm but the buyer.
const users = [];
for (const u of Object.values(E2E_USERS)) {
  const account = await AccountModel.create({ email: u.email, name: u.name, passwordHash });
  users.push(
    await UserModel.create({
      businessId: business._id,
      accountId: account._id,
      email: u.email,
      name: u.name,
      role: u.role,
      allFarms: u.role !== "customer",
    }),
  );
}
// The portal login is The Grill Lounge's, as accepting its invite would make it.
const buyer = users.find((u) => u.role === "customer")!;
await CustomerModel.create({
  businessId: business._id,
  name: E2E_USERS.customer.name,
  type: "lounge",
  email: E2E_USERS.customer.email,
  termsDays: 14,
  userId: buyer._id,
});
const houses = await HouseModel.create(
  E2E_HOUSES.map((h) => ({ ...h, nameKey: h.name.toLowerCase(), farmId: farm._id })),
);
await BatchModel.create(
  E2E_BATCHES.map((b, i) => ({
    farmId: farm._id,
    houseId: houses.find((h) => h.name === b.house)!._id,
    code: b.code,
    year: Number(b.placedOn.slice(0, 4)),
    seq: i + 1,
    breed: "Arbor Acres",
    placedOn: b.placedOn,
    delivered: b.delivered,
    pricePerChickKobo: 85_000,
  })),
);
// The codes above took the first numbers of their years.
for (const b of E2E_BATCHES)
  await CounterModel.updateOne(
    { businessId: business._id, key: `batch:${b.placedOn.slice(0, 4)}` },
    { $max: { seq: Number(b.code.slice(-2)) } },
    { upsert: true },
  );
// A member of Fowlex's staff for the admin console, still to set up an authenticator.
await PlatformUserModel.create({ ...E2E_STAFF, passwordHash });
await mongoose.disconnect();

const app = spawn(command[0], command.slice(1), {
  stdio: "inherit",
  env: {
    ...process.env,
    MONGODB_URI: uri,
    JWT_SECRET: "e2e-only-secret-that-is-long-enough-for-hs256",
    // Encrypts the staff's authenticator secrets: a fixed test key (32 bytes).
    ADMIN_TOTP_KEY: Buffer.alloc(32, 7).toString("base64"),
    PLAYWRIGHT: "1",
    // Next loads .env.local even for `next start`, so blank every outside service: tests never
    // send real email, charge through Paystack or write to Blob. (A set variable, even empty,
    // isn't overridden by .env files.) Emails go to the outbox instead.
    RESEND_API_KEY: "",
    PAYSTACK_SECRET_KEY: "",
    // Payments go to the built-in Paystack simulator, never Paystack.
    PAYSTACK_SIMULATE: "1",
    // Receipts are kept in memory.
    BLOB_READ_WRITE_TOKEN: "",
    UPLOADS_LOCAL: "1",
    CRON_SECRET: "e2e-cron-secret",
  },
});

const stop = async () => {
  app.kill("SIGTERM");
  await replSet.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", async (code) => {
  await replSet.stop();
  process.exit(code ?? 0);
});
