import { describe, expect, it } from "vitest";

import { addEquipment } from "./add";
import { listAssets } from "./service";
import { listExpenses } from "@/lib/expenses/service";
import { createSupplier } from "@/lib/suppliers/service";
import { ExpenseModel } from "@/models/expense";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-02";
/** An owner on a farm of their own business, seated. */
const owner = async () => {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
};
const generator = (over: Record<string, unknown> = {}) => ({
  name: "Generator",
  kind: "generator",
  costKobo: 60_000_000,
  purchasedOn: "2026-01-10",
  usefulLifeMonths: 24,
  paidBy: "transfer",
  ...over,
});
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; field?: string }) => ({ status: e.status, field: e.field }),
  );

/** Equipment on the farm was bought: adding it records the purchase, so spending adds up. */
describe("adding equipment the farm has", () => {
  it("records a ₦600,000 generator bought by transfer in January as equipment spending, and depreciates it", async () => {
    const actor = await owner();
    const added = await addEquipment(actor, generator({ notes: "By the pen" }), TODAY);
    expect(added).toMatchObject({ name: "Generator", costKobo: 60_000_000, purchasedOn: "2026-01-10" });
    const [expense] = await listExpenses(actor.businessId);
    expect(expense).toMatchObject({
      date: "2026-01-10",
      category: "equipment",
      description: "Generator",
      amountKobo: 60_000_000,
      method: "transfer",
      paymentStatus: "paid",
    });
    expect(added.expenseId).toBe(expense.id);
    // Spread over its life, not counted all at once in a batch: it's capital.
    expect((await ExpenseModel.findOne({ _id: expense.id, farmId: actor.farmId }).lean())!.capital).toBe(true);
    expect((await listAssets(actor.businessId, TODAY))[0].monthlyKobo).toBe(2_500_000);
  });

  it("says who it was bought from: a saved supplier, or a name", async () => {
    const actor = await owner();
    const supplier = await createSupplier(actor, { name: "Agro Tools Ltd", phone: "" });
    await addEquipment(actor, generator({ supplierId: supplier.id }), TODAY);
    await addEquipment(actor, generator({ name: "Drinkers", kind: "drinkers", payeeName: "  Mama Bisi " }), TODAY);
    const expenses = await listExpenses(actor.businessId);
    expect(expenses.find((e) => e.description === "Generator")).toMatchObject({ supplierId: supplier.id });
    expect(expenses.find((e) => e.description === "Drinkers")).toMatchObject({
      supplierId: null,
      payeeName: "Mama Bisi",
    });
  });

  it("keeps one still owed as owed, and adds it once when sent twice", async () => {
    const actor = await owner();
    const first = await addEquipment(actor, generator({ paidBy: "later", requestId: "equip-req-0001" }), TODAY);
    const again = await addEquipment(actor, generator({ paidBy: "later", requestId: "equip-req-0001" }), TODAY);
    expect(again.id).toBe(first.id);
    expect(await listExpenses(actor.businessId)).toMatchObject([{ paymentStatus: "unpaid" }]);
  });

  it("names the field to fix as the equipment form knows it", async () => {
    const actor = await owner();
    expect(await refusal(addEquipment(actor, generator({ paidBy: "paystack" }), TODAY))).toEqual({
      status: 400,
      field: "paidBy",
    });
    expect(await refusal(addEquipment(actor, generator({ costKobo: 0 }), TODAY))).toMatchObject({
      field: "costKobo",
    });
    expect(await refusal(addEquipment(actor, generator({ purchasedOn: "2027-01-01" }), TODAY))).toMatchObject({
      field: "purchasedOn",
    });
    expect(await refusal(addEquipment(actor, generator({ name: "" }), TODAY))).toMatchObject({ field: "name" });
    expect(await refusal(addEquipment(actor, generator({ usefulLifeMonths: 0 }), TODAY))).toMatchObject({
      field: "usefulLifeMonths",
    });
    expect(await ExpenseModel.countDocuments({ farmId: actor.farmId })).toBe(0);
  });
});
