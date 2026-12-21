import { describe, expect, it } from "vitest";

import { DEMO_OWNER, seedDemoFarm } from "./demo-farm";
import { stockLevels } from "@/lib/inventory/movements";
import { AccountModel } from "@/models/account";
import { BatchModel } from "@/models/batch";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { WalletModel } from "@/models/wallet";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-21";

/** The marketing site shows this farm: it must look like a farm that's doing well, every time. */
describe("the demo farm", () => {
  it("is a healthy broiler business: three batches sold and closed, two growing, a profit, nothing overdue or missing", async () => {
    const { businessId, farmId } = await seedDemoFarm(TODAY);

    const batches = await BatchModel.find({ businessId }).lean();
    expect(batches).toHaveLength(5);
    expect(batches.filter((b) => b.status === "closed")).toHaveLength(3);

    // Everything used was bought: the store never ran short.
    for (const [item, level] of await stockLevels(farmId)) {
      expect(level.shortSince, item).toBeNull();
      expect(level.onHand, item).toBeGreaterThanOrEqual(0);
    }

    const invoices = await InvoiceModel.find({ businessId }).lean();
    const sold = invoices.reduce((sum, i) => sum + i.totalKobo, 0);
    const spent = (await ExpenseModel.find({ businessId }).lean()).reduce((sum, e) => sum + e.amountKobo, 0);
    expect(sold).toBeGreaterThan(spent);
    // Credit only on the latest sales: nothing is past its due date.
    expect(invoices.filter((i) => i.paidKobo < i.totalKobo && i.dueDate < TODAY)).toEqual([]);

    expect((await WalletModel.findOne({ businessId }).lean())!.balance).toBe(486_250_000);
    expect(await AccountModel.exists({ email: DEMO_OWNER.email })).toBeTruthy();
  }, 120_000);
});
