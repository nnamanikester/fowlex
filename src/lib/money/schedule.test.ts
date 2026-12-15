import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { defaultSchedule } from "./charges";
import { chargesForBusiness, feeSchedule, feeSchedules, validateFeeSchedule } from "./schedule";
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
    expect(inside.charges.net).toBe(N(49_150));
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
