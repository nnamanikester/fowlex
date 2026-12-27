import { describe, expect, it } from "vitest";

import { newObjectId } from "./object-id";
import { createHouse, listHouses } from "@/lib/houses/service";
import { createItem, listItems } from "@/lib/inventory/items";
import { createAdvance, listAdvances } from "@/lib/people/advances";
import { createEmployee, listEmployees } from "@/lib/people/service";
import { ExpenseModel } from "@/models/expense";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

async function twoFarms() {
  const ada = actor({ email: "a@f.com" });
  const bayo = actor({ email: "b@f.com" });
  await seatActors();
  return { ada, bayo };
}

const ITEM = { name: "Wood shavings", category: "litter", unit: "bag", logDaily: false };
const HOUSE = { name: "Pen A", capacity: 2000 };
const PERSON = { name: "Musa Ali", job: "Security", payType: "monthly", rateKobo: 5_000_000 };

describe("ids made on the phone, for items, houses and people", () => {
  it("make the item's id; sent twice, it's one item; a bad or another farm's id is refused", async () => {
    const { ada, bayo } = await twoFarms();
    const id = newObjectId();
    expect((await createItem(ada, { ...ITEM, id })).id).toBe(id);
    expect((await createItem(ada, { ...ITEM, id })).id).toBe(id);
    expect((await listItems(ada.farmId)).filter((i) => i.name === "Wood shavings")).toHaveLength(1);
    expect(await refusal(createItem(ada, { ...ITEM, name: "Sawdust", id: "bad" }))).toEqual({
      status: 400,
      code: "invalid_id",
      field: "id",
    });
    // Bayo's farm can't take Ada's item's id, nor see it.
    expect(await refusal(createItem(bayo, { ...ITEM, id }))).toMatchObject({ status: 409, code: "id_taken" });
    expect(await listItems(bayo.farmId)).toEqual([]);
  });

  it("make the house's id the same way, the tenant guard holding", async () => {
    const { ada, bayo } = await twoFarms();
    const id = newObjectId();
    expect((await createHouse(ada, { ...HOUSE, id })).id).toBe(id);
    expect((await createHouse(ada, { ...HOUSE, id })).id).toBe(id);
    expect(await listHouses(ada.farmId)).toHaveLength(1);
    expect(await refusal(createHouse(bayo, { ...HOUSE, id }))).toMatchObject({ status: 409, code: "id_taken" });
    expect(await refusal(createHouse(ada, { ...HOUSE, name: "Pen B", id: { $ne: null } }))).toMatchObject({
      code: "invalid_id",
    });
    expect(await listHouses(bayo.farmId)).toEqual([]);
    // A name the farm has is still refused, under a new id.
    expect(await refusal(createHouse(ada, { ...HOUSE, id: newObjectId() }))).toMatchObject({
      status: 409,
      field: "name",
    });
  });

  it("make a person's id, and an advance's, so neither is given twice", async () => {
    const { ada, bayo } = await twoFarms();
    const id = newObjectId();
    expect((await createEmployee(ada, { ...PERSON, id }, TODAY)).id).toBe(id);
    expect((await createEmployee(ada, { ...PERSON, id }, TODAY)).id).toBe(id);
    expect(await listEmployees(ada.businessId)).toHaveLength(1);
    expect(await refusal(createEmployee(bayo, { ...PERSON, id }, TODAY))).toMatchObject({ code: "id_taken" });
    expect(await refusal(createEmployee(ada, { ...PERSON, id: "zz" }, TODAY))).toMatchObject({ code: "invalid_id" });
    expect(await listEmployees(bayo.businessId)).toEqual([]);

    const advance = { id: newObjectId(), employeeId: id, amountKobo: 1_000_000, paidBy: "cash" };
    const first = await createAdvance(ada, advance, TODAY);
    const again = await createAdvance(ada, advance, TODAY);
    expect(again.id).toBe(first.id);
    expect((await listAdvances(ada.businessId, { page: 1, size: 50 })).total).toBe(1);
    // One advance, one labour expense.
    expect(await ExpenseModel.countDocuments({ businessId: ada.businessId, "source.kind": "advance" })).toBe(1);
    expect(await refusal(createAdvance(ada, { ...advance, id: "nope" }, TODAY))).toMatchObject({ code: "invalid_id" });
  });
});
