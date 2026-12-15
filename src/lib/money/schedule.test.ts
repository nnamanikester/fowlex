import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { defaultSchedule } from "./charges";
import { chargesForBusiness, feePayerOf, feeSchedule, feeSchedules, validateFeeSchedule } from "./schedule";
import { withTransaction } from "@/lib/db";
import { BusinessModel } from "@/models/business";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
const farm = actor();
const base = () => ({ ...defaultSchedule(NG) }) as unknown as Record<string, unknown>;

describe("the fee schedule in force", () => {
  it("is Paystack's published one until something is saved, read in a transaction too", async () => {
    expect(await feeSchedule(NG)).toEqual(defaultSchedule(NG));
    expect(await feeSchedules()).toEqual([defaultSchedule(NG)]);
    const inside = await withTransaction(async (session) => ({
      schedule: await feeSchedule(NG, session),
      charges: await chargesForBusiness(farm.businessId, "payment", N(50_000), session),
    }));
    expect(inside.schedule).toEqual(defaultSchedule(NG));
    // The customer pays Paystack's fee on top, unless the console says otherwise: the business gets the bill.
    expect(inside.charges).toMatchObject({ feePaidBy: "customer", net: N(50_000), total: 5_086_295 });
  });

  it("fills in what a saved schedule leaves out from the country's own, and nothing for a plan's missing rates", async () => {
    await PlatformSettingsModel.create({
      key: "platform",
      feeSchedules: [
        { countryCode: "NG", currency: "NGN", transfer: [], fowlex: [{ planKey: "starter" }] },
        { countryCode: "GH", currency: "GHS", transfer: [{ upToMinor: null, feeMinor: 1 }] },
      ],
    });
    const s = await feeSchedule(NG);
    // The console lists only the countries Fowlex moves money in, each with what's saved for it.
    expect(await feeSchedules()).toEqual([s]);
    expect(s.payment).toEqual(defaultSchedule(NG).payment);
    expect(s.transfer).toEqual(defaultSchedule(NG).transfer);
    expect(s.fowlex).toEqual({
      starter: { payment: { percentBps: 0, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 0 } },
    });
  });

  it("reads who pays Paystack's fee as saved, the customer when nothing (or nonsense) is", async () => {
    expect(await feePayerOf(farm.businessId)).toBe("customer");
    await PlatformSettingsModel.create({
      key: "platform",
      feeSchedules: [{ countryCode: "NG", currency: "NGN", feePaidBy: "business", transfer: [] }],
    });
    expect(await feePayerOf(farm.businessId)).toBe("business");
    expect(await chargesForBusiness(farm.businessId, "payment", N(50_000))).toMatchObject({
      feePaidBy: "business",
      net: N(49_150),
      total: N(50_000),
    });
    // A payment asked for with the customer paying still settles that way.
    expect((await chargesForBusiness(farm.businessId, "payment", N(50_000), undefined, "customer")).feePaidBy).toBe(
      "customer",
    );
    await PlatformSettingsModel.collection.updateOne(
      { key: "platform" },
      { $set: { "feeSchedules.0.feePaidBy": "nobody" } },
    );
    expect(await feePayerOf(farm.businessId)).toBe("customer");
  });

  it("charges a business on a plan that's gone as on no plan", async () => {
    await BusinessModel.updateOne({ _id: farm.businessId }, { $set: { planId: new Types.ObjectId() } });
    expect((await chargesForBusiness(farm.businessId, "payout", N(10_000))).total).toBe(N(10_025));
  });
});

describe("checking a schedule from the console", () => {
  it("takes a schedule with no cap and no Fowlex charges", () => {
    const input = base();
    input.payment = { percentBps: 150, flatMinor: 0, flatFromMinor: 0 };
    delete input.fowlex;
    expect(validateFeeSchedule(input)).toMatchObject({ payment: { capMinor: null }, fowlex: {} });
    expect(validateFeeSchedule({ ...base(), fowlex: { growth: null } }).fowlex).toEqual({
      growth: { payment: { percentBps: 0, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 0 } },
    });
  });

  it("takes who pays Paystack's fee, the customer when not said, and refuses anyone else", () => {
    expect(validateFeeSchedule({ ...base(), feePaidBy: undefined }).feePaidBy).toBe("customer");
    expect(validateFeeSchedule({ ...base(), feePaidBy: "business" }).feePaidBy).toBe("business");
    expect(() => validateFeeSchedule({ ...base(), feePaidBy: "fowlex" })).toThrow(
      expect.objectContaining({ field: "feePaidBy" }),
    );
    // A fee of everything can't be passed on: nothing would be left of what the customer pays.
    const all = { percentBps: 10_000, flatMinor: 0, flatFromMinor: 0, capMinor: null };
    expect(() => validateFeeSchedule({ ...base(), payment: all })).toThrow(
      expect.objectContaining({ field: "payment" }),
    );
    expect(validateFeeSchedule({ ...base(), payment: all, feePaidBy: "business" }).payment.percentBps).toBe(10_000);
  });

  it("refuses one with no country, or no payment fee", () => {
    expect(() => validateFeeSchedule({})).toThrow("doesn't move money");
    const input = base();
    delete input.payment;
    expect(() => validateFeeSchedule(input)).toThrow(expect.objectContaining({ field: "payment" }));
    expect(() => validateFeeSchedule({ ...base(), transfer: undefined })).toThrow(
      expect.objectContaining({ field: "transfer" }),
    );
  });
});
