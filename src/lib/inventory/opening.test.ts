import { describe, expect, it } from "vitest";

import { createItem } from "./items";
import { recordMovement, stockLevels } from "./movements";
import type { CurrentUser } from "@/lib/auth/current-user";
import { listExpenses } from "@/lib/expenses/service";
import { ExpenseModel } from "@/models/expense";
import { actor as person, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-02";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; field?: string }) => ({ status: e.status, field: e.field }),
  );

async function farm(role: CurrentUser["role"] = "owner") {
  const actor = person({ email: "a@f.com", role });
  await seatActors();
  const feed = await createItem(actor, { name: "Layer mash", category: "feed", unit: "bag", unitKg: 25 });
  return { actor, feed };
}

/** Stock on hand didn't appear from nowhere: recording it records what it cost, as spending. */
describe("opening stock is a purchase", () => {
  it("puts 40 bags at ₦18,000 in spending as ₦720,000 paid in cash, on the day they were bought", async () => {
    const { actor, feed } = await farm();
    const m = await recordMovement(
      actor,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 40, unitCostKobo: 1_800_000, date: "2026-11-10" },
      TODAY,
    );
    expect(m).toMatchObject({ type: "purchase", quantity: 40, unitCostKobo: 1_800_000, date: "2026-11-10" });
    expect((await stockLevels(actor.farmId)).get(feed.id)).toMatchObject({ onHand: 40, valueKobo: 72_000_000 });
    const [expense] = await listExpenses(actor.businessId);
    expect(expense).toMatchObject({
      date: "2026-11-10",
      amountKobo: 72_000_000,
      method: "cash",
      paymentStatus: "paid",
      approval: "approved",
      notes: "Stock on hand when it was first recorded",
    });
    expect(expense.description).toContain("Layer mash");
  });

  it("takes what it all cost, as the flows ask it: 3 bags for ₦50,000 cost ₦50,000, not 3 × a rounded price", async () => {
    const { actor, feed } = await farm();
    await recordMovement(
      actor,
      { itemId: feed.id, type: "opening", paidBy: "transfer", quantity: 3, totalKobo: 5_000_000, date: "2026-11-10" },
      TODAY,
    );
    expect((await stockLevels(actor.farmId)).get(feed.id)).toMatchObject({ onHand: 3, valueKobo: 5_000_000 });
    const [expense] = await listExpenses(actor.businessId);
    expect(expense).toMatchObject({ amountKobo: 5_000_000, method: "transfer" });
    expect(expense.lines[0]).toMatchObject({ quantity: 3, totalKobo: 5_000_000, unitCostKobo: 1_666_667 });
    // A total that isn't whole kobo, or below nothing, is refused by the cost.
    for (const totalKobo of [-1, 1.5, "lots"])
      expect(
        await refusal(
          recordMovement(actor, { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 1, totalKobo }, TODAY),
        ),
      ).toMatchObject({ status: 400, field: "unitCostKobo" });
  });

  it("keeps stock still owed for as owed, and says nothing is recorded without how it was paid", async () => {
    const { actor, feed } = await farm();
    expect(
      await refusal(recordMovement(actor, { itemId: feed.id, type: "opening", quantity: 5, unitCostKobo: 100 }, TODAY)),
    ).toEqual({ status: 400, field: "paidBy" });
    // Paystack sends money: stock already on hand was paid some other way, or is owed.
    expect(
      await refusal(
        recordMovement(
          actor,
          { itemId: feed.id, type: "opening", paidBy: "paystack", quantity: 5, unitCostKobo: 100 },
          TODAY,
        ),
      ),
    ).toEqual({ status: 400, field: "paidBy" });
    expect(await ExpenseModel.countDocuments({ farmId: actor.farmId })).toBe(0);

    await recordMovement(
      actor,
      { itemId: feed.id, type: "opening", paidBy: "later", quantity: 10, unitCostKobo: 1_900_000 },
      TODAY,
    );
    expect((await listExpenses(actor.businessId))[0]).toMatchObject({
      date: TODAY,
      amountKobo: 19_000_000,
      paymentStatus: "unpaid",
    });
  });

  it("records it once when the same entry is sent twice", async () => {
    const { actor, feed } = await farm();
    const entry = {
      itemId: feed.id,
      type: "opening",
      paidBy: "transfer",
      quantity: 2,
      unitCostKobo: 1_800_000,
      requestId: "opening-req-0001",
    };
    const first = await recordMovement(actor, entry, TODAY);
    const again = await recordMovement(actor, entry, TODAY);
    expect(again!.id).toBe(first!.id);
    expect(await ExpenseModel.countDocuments({ farmId: actor.farmId })).toBe(1);
    expect((await stockLevels(actor.farmId)).get(feed.id)!.onHand).toBe(2);
  });
});
