import mongoose, { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { walletsMigration } from "./2026-12-24-wallets";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => walletsMigration.up({ dryRun, log: () => {} });
const wallets = () => mongoose.connection.collection("wallets");
const businesses = () => mongoose.connection.collection("businesses");

afterEach(() => vi.unstubAllEnvs());

describe("the wallets migration", () => {
  it("is listed after the duplicate deal payments migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-24-wallets")).toBe(ids.indexOf("2026-12-23-duplicate-deal-payments") + 1);
  });

  it("gives every business a ₦0 wallet and Fowlex one platform wallet, once, never resetting one", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_x");
    // An older business written before country and currency were kept is taken to be Nigerian.
    const { insertedId: old } = await businesses().insertOne({ name: "Old Farm", slug: "old", deletedAt: null });
    const { insertedId: gone } = await businesses().insertOne({
      name: "Gone",
      slug: "gone",
      countryCode: "NG",
      currency: "NGN",
      deletedAt: new Date(),
    });
    const before = await businesses().countDocuments({ deletedAt: null });

    expect(await run(true)).toEqual({ mode: "live", businessWallets: before, platformWallets: 1 });
    expect(await wallets().countDocuments()).toBe(0);

    expect(await run()).toEqual({ mode: "live", businessWallets: before, platformWallets: 1 });
    const made = await wallets().find().toArray();
    expect(made).toHaveLength(before + 1);
    expect(made.every((w) => w.balance === 0 && w.held === 0 && w.mode === "live" && w.status === "active")).toBe(true);
    expect(made.find((w) => String(w.businessId) === String(old))).toMatchObject({
      countryCode: "NG",
      currency: "NGN",
    });
    expect(made.find((w) => String(w.businessId) === String(gone))).toBeUndefined();
    expect(made.filter((w) => w.ownerType === "platform")).toEqual([
      expect.objectContaining({ businessId: null, countryCode: "NG", currency: "NGN" }),
    ]);

    // A wallet that has moved since is left as it is by a second run.
    await wallets().updateOne({ businessId: old }, { $set: { balance: 5_000 } });
    expect(await run()).toEqual({ mode: "live", businessWallets: 0, platformWallets: 0 });
    expect((await wallets().findOne({ businessId: old }))?.balance).toBe(5_000);
    expect(await wallets().countDocuments()).toBe(before + 1);
  });

  it("makes test wallets with test keys, beside any live ones", async () => {
    const id = new Types.ObjectId();
    await businesses().insertOne({
      _id: id,
      name: "T",
      slug: "t",
      countryCode: "NG",
      currency: "NGN",
      deletedAt: null,
    });
    await run();
    expect((await wallets().findOne({ businessId: id }))?.mode).toBe("test");
  });
});
