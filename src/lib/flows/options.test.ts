import { describe, expect, it } from "vitest";

import { batchOptions, contractOptions, expenseOptions, FLOW_OPTIONS, invoiceOptions, optionsKind } from "./options";
import { createBatch } from "@/lib/batches/service";
import { createCustomer, setCustomerStatus } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { createLog } from "@/lib/logs/service";
import { createSupplier } from "@/lib/suppliers/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

describe("what a flow opened from anywhere starts from", () => {
  it("gives billing and contracts the active customers, and the contract the usual terms", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const grill = await createCustomer(owner, {
      name: "The Grill",
      type: "restaurant",
      email: "grill@x.ng",
      termsDays: 7,
    });
    const gone = await createCustomer(owner, { name: "Old Lounge", type: "lounge" });
    await setCustomerStatus(owner, gone.id, "archived");

    expect(await invoiceOptions(owner)).toEqual({
      customers: [{ id: grill.id, name: "The Grill", email: "grill@x.ng" }],
      vatRateBps: null,
    });
    expect(await contractOptions(owner, grill.id)).toEqual({
      customers: [{ id: grill.id, name: "The Grill", termsDays: 7 }],
      templates: [],
      usual: null,
    });
  });

  it("gives Spend money the categories, the farm's lists and what the role may do", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const options = await expenseOptions(owner);
    expect(options.categories.length).toBeGreaterThan(0);
    expect(options).toMatchObject({ items: [], batches: [], hatchery: false, canWrite: true, canPay: true });
    const staff = actor({ email: "s@f.com", role: "staff", noFarm: true });
    await seatActors();
    expect(await expenseOptions(staff)).toMatchObject({ items: [], batches: [], canWrite: false });
  });

  it("gives a batch's sheets the houses, the hatcheries and the day of its last record", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
    const hatchery = await createSupplier(owner, { name: "Amo Byng", supplies: ["chicks"] });
    await createSupplier(owner, { name: "Feed Mill", supplies: ["feed"] });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-12-01",
        breed: "Ross 308",
        delivered: 200,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      "2026-12-01",
    );
    const booking = await batchOptions(owner);
    expect(booking.houses.map((h) => h.name)).toEqual(["House 1"]);
    expect(booking.hatcheries).toContainEqual({ id: hatchery.id, name: "Amo Byng", chicks: true, payable: false });
    expect(booking.lastRecord).toBeNull();
    expect((await batchOptions(owner, batch.id)).lastRecord).toBe("2026-12-01");
    await createLog(owner, { batchId: batch.id, date: "2026-12-05", deaths: 1 }, {}, "2026-12-05");
    expect((await FLOW_OPTIONS.batch.load(owner, new URLSearchParams({ batchId: batch.id }))).lastRecord).toBe(
      "2026-12-05",
    );
    // Someone on no farm books nothing; someone who can't see suppliers gets none.
    const staff = actor({ email: "s@f.com", role: "staff", noFarm: true });
    await seatActors();
    expect(await batchOptions(staff, batch.id)).toEqual({ houses: [], hatcheries: [], lastRecord: null });
  });

  it("knows each kind and its permission, and refuses any other", () => {
    expect(optionsKind("invoice")).toBe("invoice");
    expect(FLOW_OPTIONS.contract.permission).toBe("contract.write");
    expect(() => optionsKind("rocket")).toThrow("There's no such flow.");
  });
});
