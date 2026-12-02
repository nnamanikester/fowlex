import { describe, expect, it } from "vitest";

import { createItem } from "./items";
import { listMovements, recordMovement, stockLevels } from "./movements";
import type { CurrentUser } from "@/lib/auth/current-user";
import { listExpenses } from "@/lib/expenses/service";
import { ExpenseModel } from "@/models/expense";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-02";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; field?: string }) => ({ status: e.status, field: e.field }),
  );

/** 20 bags of feed on the books at ₦18,000, paid in cash. */
async function farm() {
  const actor: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const feed = await createItem(actor, { name: "Finisher", category: "feed", unit: "bag", unitKg: 25 });
  await recordMovement(
    actor,
    { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 20, unitCostKobo: 1_800_000, date: "2026-11-01" },
    TODAY,
  );
  return { actor, feed };
}

/** A count above the books: the extra was bought and not recorded, or miscounted before. */
describe("a count that finds more than recorded", () => {
  it("records 5 extra bags bought at ₦19,000 as a ₦95,000 purchase, still owed", async () => {
    const { actor, feed } = await farm();
    const m = await recordMovement(
      actor,
      { itemId: feed.id, type: "count", counted: 25, extra: "bought", unitCostKobo: 1_900_000, paidBy: "later" },
      TODAY,
    );
    expect(m).toMatchObject({ type: "purchase", quantity: 5, unitCostKobo: 1_900_000 });
    expect((await stockLevels(actor.farmId)).get(feed.id)).toMatchObject({ onHand: 25, valueKobo: 45_500_000 });
    const [bought] = await listExpenses(actor.farmId);
    expect(bought).toMatchObject({ amountKobo: 9_500_000, paymentStatus: "unpaid", date: TODAY });
    expect(bought.notes).toBe("Found in a count of 25 bags: bought, not recorded then");
  });

  it("puts the stock right with no spending when it was miscounted before", async () => {
    const { actor, feed } = await farm();
    await recordMovement(actor, { itemId: feed.id, type: "count", counted: 22, extra: "miscounted" }, TODAY);
    expect((await stockLevels(actor.farmId)).get(feed.id)!.onHand).toBe(22);
    expect((await listMovements(actor.farmId, feed.id))[0]).toMatchObject({ type: "adjustment", quantity: 2 });
    expect(await ExpenseModel.countDocuments({ farmId: actor.farmId })).toBe(1);
  });

  it("asks where the extra came from, and what it cost and how it was paid when bought", async () => {
    const { actor, feed } = await farm();
    const count = (more: Record<string, unknown>) =>
      refusal(recordMovement(actor, { itemId: feed.id, type: "count", counted: 21, ...more }, TODAY));
    expect(await count({})).toEqual({ status: 400, field: "extra" });
    expect(await count({ extra: "bought", paidBy: "cash" })).toEqual({ status: 400, field: "unitCostKobo" });
    expect(await count({ extra: "bought", unitCostKobo: 1_800_000 })).toEqual({ status: 400, field: "paidBy" });
    // A count below the books needs none of it: the missing stock is recorded as before.
    await recordMovement(actor, { itemId: feed.id, type: "count", counted: 18 }, TODAY);
    expect((await stockLevels(actor.farmId)).get(feed.id)!.onHand).toBe(18);
    expect(await ExpenseModel.countDocuments({ farmId: actor.farmId })).toBe(1);
  });
});
