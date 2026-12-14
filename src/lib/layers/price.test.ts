import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { eggTrayPrice } from "./price";
import { SalesOrderModel } from "@/models/sales-order";
import { setupTestDb } from "@/test/db";

setupTestDb();

describe("eggTrayPrice", () => {
  it("averages the price a tray over eggs delivered in the last 90 days, weighted by trays", async () => {
    const businessId = new Types.ObjectId();
    const order = (deliveredOn: string | null, status: string, eggLines: { trays: number; priceKobo: number }[]) =>
      SalesOrderModel.collection.insertOne({
        businessId,
        customerId: new Types.ObjectId(),
        number: `SO-${Math.random()}`,
        deliveryDate: deliveredOn ?? "2026-11-20",
        deliveredOn,
        status,
        lines: [],
        eggLines,
        deliveryKobo: 0,
        totalKobo: 1,
        deletedAt: null,
      });
    expect(await eggTrayPrice(String(businessId), "2026-11-26")).toBeNull();
    // 30 trays at ₦3,000 and 10 at ₦3,400: ₦3,100 a tray.
    await order("2026-11-20", "delivered", [{ trays: 30, priceKobo: 300_000 }]);
    await order("2026-10-01", "invoiced", [{ trays: 10, priceKobo: 340_000 }]);
    // Not counted: too old, not delivered, or birds only.
    await order("2026-08-01", "delivered", [{ trays: 100, priceKobo: 100 }]);
    await order(null, "pending", [{ trays: 100, priceKobo: 100 }]);
    await order("2026-11-21", "delivered", []);
    expect(await eggTrayPrice(String(businessId), "2026-11-26")).toBe(310_000);
  });
});
