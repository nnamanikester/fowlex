import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { walletMode } from "./mode";
import { available, businessWallet, businessWalletsTotal, platformWallet } from "./service";
import { createBusiness } from "@/lib/businesses/service";
import { withTransaction } from "@/lib/db";
import { ALL_BUSINESSES, inBusiness, TenantError } from "@/lib/tenancy/context";
import { WalletModel } from "@/models/wallet";
import { actor } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const NG = { countryCode: "NG", currency: "NGN" };
const owner = actor();
const other = actor();

afterEach(() => vi.unstubAllEnvs());

describe("wallet mode", () => {
  it("is live only with Paystack's live key; test keys, the simulator and none are test", () => {
    expect(walletMode({ PAYSTACK_SECRET_KEY: "sk_live_abc" })).toBe("live");
    expect(walletMode({ PAYSTACK_SECRET_KEY: "sk_test_abc" })).toBe("test");
    expect(walletMode({ PAYSTACK_SIMULATE: "1" })).toBe("test");
    expect(walletMode({})).toBe("test");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_x");
    expect(walletMode()).toBe("live");
  });
});

describe("business wallets", () => {
  it("are made at ₦0 with the business, in its country and currency, in this mode", async () => {
    const business = await createBusiness({ name: "Green Acres" });
    const wallets = await WalletModel.find({ businessId: business._id }).lean();
    expect(wallets).toEqual([
      expect.objectContaining({
        ownerType: "business",
        countryCode: "NG",
        currency: "NGN",
        mode: "test",
        balance: 0,
        held: 0,
        status: "active",
        version: 0,
      }),
    ]);
    expect(available(wallets[0])).toBe(0);
  });

  it("are made with the business in its transaction, or not at all", async () => {
    await expect(
      withTransaction(async (session) => {
        await createBusiness({ name: "Gone Acres" }, session);
        throw new Error("changed my mind");
      }),
    ).rejects.toThrow("changed my mind");
    expect(await WalletModel.countDocuments().setOptions(ALL_BUSINESSES)).toBe(0);
  });

  it("creating a business's wallet twice in a race makes one wallet", async () => {
    const made = await Promise.all(Array.from({ length: 12 }, () => businessWallet(owner.businessId)));
    expect(new Set(made.map((w) => String(w._id))).size).toBe(1);
    expect(await WalletModel.countDocuments({ businessId: owner.businessId })).toBe(1);
  });

  it("read the winner's when another caller made it first, outside a transaction; inside one, the race goes up", async () => {
    const made = await businessWallet(owner.businessId, { region: NG });
    const lost = Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
    const spy = vi.spyOn(WalletModel, "findOneAndUpdate").mockImplementationOnce(() => {
      throw lost;
    });
    expect(String((await businessWallet(owner.businessId))._id)).toBe(String(made._id));
    spy.mockImplementationOnce(() => {
      throw lost;
    });
    await expect(withTransaction((session) => businessWallet(owner.businessId, { session }))).rejects.toBe(lost);
    spy.mockImplementationOnce(() => {
      throw new Error("down");
    });
    await expect(platformWallet(NG)).rejects.toThrow("down");
    await platformWallet(NG);
    spy.mockImplementationOnce(() => {
      throw lost;
    });
    expect((await platformWallet(NG)).ownerType).toBe("platform");
  });

  it("keep live and test apart", async () => {
    const test = await businessWallet(owner.businessId);
    const live = await businessWallet(owner.businessId, { mode: "live" });
    expect(String(live._id)).not.toBe(String(test._id));
    expect([test.mode, live.mode]).toEqual(["test", "live"]);
  });

  it("stay behind the wall between businesses", async () => {
    await businessWallet(other.businessId);
    await expect(inBusiness(owner.businessId, () => businessWallet(other.businessId))).rejects.toThrow(TenantError);
    // Inside a business, only its own wallet is found, whatever the filter.
    await businessWallet(owner.businessId);
    const seen = await inBusiness(owner.businessId, () => WalletModel.find({}).lean());
    expect(seen.map((w) => String(w.businessId))).toEqual([owner.businessId]);
    // Outside one, a scan that names nobody is refused.
    await expect(WalletModel.find({ currency: "NGN" }).lean()).rejects.toThrow(TenantError);
  });

  it("refuse a business that isn't there, and a business with no business", async () => {
    await expect(businessWallet(oid())).rejects.toMatchObject({ status: 404 });
    await expect(WalletModel.create({ ownerType: "business", ...NG, mode: "test" })).rejects.toThrow(
      "A business wallet names its business",
    );
    await expect(WalletModel.create({ ownerType: "platform", businessId: oid(), ...NG, mode: "test" })).rejects.toThrow(
      "the platform wallet names none",
    );
  });
});

describe("the platform wallet", () => {
  it("is one per country, currency and mode, made at ₦0, and belongs to no business", async () => {
    const made = await Promise.all(Array.from({ length: 8 }, () => platformWallet(NG)));
    expect(new Set(made.map((w) => String(w._id))).size).toBe(1);
    expect(made[0]).toMatchObject({ ownerType: "platform", businessId: null, balance: 0, mode: "test" });
    expect(String((await platformWallet(NG, { mode: "live" }))._id)).not.toBe(String(made[0]._id));
    // Found the same way from inside a business's request, never as the business's own.
    const inside = await inBusiness(owner.businessId, () => platformWallet(NG));
    expect(String(inside._id)).toBe(String(made[0]._id));
    expect(await inBusiness(owner.businessId, () => WalletModel.countDocuments({}))).toBe(0);
  });

  it("is refused for a country and currency Fowlex doesn't move money in", async () => {
    await expect(platformWallet({ countryCode: "NG", currency: "USD" })).rejects.toThrow("doesn't move money");
  });
});

describe("the total of business wallets", () => {
  it("adds every business's wallet in one mode: a test-mode wallet never counts in a live total", async () => {
    const live = await businessWallet(owner.businessId, { mode: "live" });
    const otherLive = await businessWallet(other.businessId, { mode: "live" });
    const test = await businessWallet(owner.businessId, { mode: "test" });
    const platform = await platformWallet(NG, { mode: "live" });
    const set = (id: unknown, balance: number, held = 0) =>
      mongoose.connection.collection("wallets").updateOne({ _id: id as never }, { $set: { balance, held } });
    await set(live._id, 10_000, 1_000);
    await set(otherLive._id, 25_000);
    await set(test._id, 9_999_999);
    await set(platform._id, 1_000_000);
    expect(await businessWalletsTotal(NG, "live")).toEqual({ balance: 35_000, held: 1_000, wallets: 2 });
    expect(await businessWalletsTotal(NG, "test")).toEqual({ balance: 9_999_999, held: 0, wallets: 1 });
    // Read from inside a business's request too: it's Fowlex's figure, across businesses.
    expect((await inBusiness(owner.businessId, () => businessWalletsTotal(NG, "live"))).balance).toBe(35_000);
    expect(await businessWalletsTotal({ countryCode: "GH", currency: "GHS" }, "live")).toEqual({
      balance: 0,
      held: 0,
      wallets: 0,
    });
    // This server's mode when none is given (test keys here).
    expect((await businessWalletsTotal(NG)).balance).toBe(9_999_999);
  });
});
