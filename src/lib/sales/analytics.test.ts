import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { comingSales, paymentMix } from "./analytics";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { PaymentModel } from "@/models/payment";
import { SettingsModel } from "@/models/settings";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

describe("paymentMix", () => {
  it("adds up what customers paid between two days, by how", async () => {
    const farmId = new Types.ObjectId();
    const pay = (date: string, method: string, amountKobo: number) =>
      PaymentModel.collection.insertOne({
        farmId,
        invoiceId: new Types.ObjectId(),
        customerId: new Types.ObjectId(),
        amountKobo,
        method,
        date,
        deletedAt: null,
      });
    await pay("2026-11-02", "cash", 100_000);
    await pay("2026-11-05", "cash", 50_000);
    await pay("2026-11-07", "paystack", 70_000);
    await pay("2026-10-30", "bank-transfer", 999);
    expect(await paymentMix(String(farmId), "2026-11-01", "2026-11-28")).toEqual({
      "bank-transfer": 0,
      cash: 150_000,
      paystack: 70_000,
    });
  });
});

describe("comingSales", () => {
  it("lists the batches selling in the next 30 days, at the projected price", async () => {
    const owner: CurrentUser = {
      id: String(oid()),
      farmId: String(oid()),
      name: "Ada",
      email: "a@f.com",
      role: "owner",
    };
    const house = await createHouse(owner, { name: "House 1", capacity: 9000 });
    const place = async (placedOn: string) =>
      (
        await createBatch(
          owner,
          {
            houseId: house.id,
            placedOn,
            breed: "Ross 308",
            delivered: 1000,
            pricePerChickKobo: 85_000,
            targetSellAgeDays: 42,
            targetWeightGrams: 2200,
          },
          { confirm: true },
          TODAY,
        )
      ).batch;
    const soon = await place("2026-11-01"); // Sells 13 December.
    await place("2026-11-27"); // Sells 8 January: past 30 days.
    expect((await comingSales(owner.farmId, TODAY)).map((s) => [s.code, s.saleOn, s.salesKobo])).toEqual([
      [soon.code, "2026-12-13", null],
    ]);
    // With a price a bird, what they'd bring.
    await SettingsModel.collection.updateOne(
      { farmId: new Types.ObjectId(owner.farmId) },
      { $set: { prices: [{ _id: new Types.ObjectId(), name: "Live bird", pricing: "perBird", priceKobo: 700_000 }] } },
      { upsert: true },
    );
    const [sale] = await comingSales(owner.farmId, TODAY);
    expect(sale).toMatchObject({ daysLeft: 15, birds: 1000, salesKobo: 1000 * 700_000 });
  });
});
