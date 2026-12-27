import { describe, expect, it } from "vitest";

import { clientId, isIdClash } from "./client-id";
import { newObjectId } from "./object-id";
import { createContract, listContracts } from "@/lib/contracts/service";
import { createCustomer, getCustomer, listCustomers } from "@/lib/customers/service";
import { createSupplier, listSuppliers } from "@/lib/suppliers/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

async function twoBusinesses() {
  const ada = actor({ email: "a@f.com" });
  const bayo = actor({ email: "b@f.com" });
  await seatActors();
  return { ada, bayo };
}

describe("ids made on the phone", () => {
  it("are ObjectIds, each new", () => {
    const a = newObjectId();
    const b = newObjectId();
    expect(a).toMatch(/^[0-9a-f]{24}$/);
    expect(a).not.toBe(b);
    // The first four bytes are the time, as MongoDB's own.
    expect(newObjectId(Date.UTC(2026, 11, 26)).slice(0, 8)).toBe(
      Math.floor(Date.UTC(2026, 11, 26) / 1000).toString(16),
    );
  });

  it("are taken only as 24-hex ObjectIds", () => {
    expect(clientId({})).toBeUndefined();
    expect(clientId({ id: "" })).toBeUndefined();
    expect(String(clientId({ id: "a".repeat(24) }))).toBe("a".repeat(24));
    for (const id of ["nope", 42, "a".repeat(23), "z".repeat(24), { $gt: "" }])
      expect(() => clientId({ id })).toThrow("That record's id can't be used. Add it again.");
    expect(isIdClash({ code: 11000, keyPattern: { _id: 1 } })).toBe(true);
    expect(isIdClash({ code: 11000, keyPattern: { nameKey: 1 } })).toBe(false);
  });

  it("make the customer's id, and the same id sent twice is the same customer", async () => {
    const { ada } = await twoBusinesses();
    const id = newObjectId();
    const first = await createCustomer(ada, { id, name: "Mama Ngozi", type: "other" });
    expect(first.id).toBe(id);
    // Sent again from the phone (back online, a retry): the one already added, never two.
    const again = await createCustomer(ada, { id, name: "Mama Ngozi", type: "other" });
    expect(again.id).toBe(id);
    expect((await listCustomers(ada.businessId)).filter((c) => c.name === "Mama Ngozi")).toHaveLength(1);
  });

  it("refuse a bad id, and an id another business's record has, leaving theirs as it was", async () => {
    const { ada, bayo } = await twoBusinesses();
    expect(await refusal(createCustomer(ada, { id: "not-an-id", name: "Grill", type: "other" }))).toEqual({
      status: 400,
      code: "invalid_id",
      field: "id",
    });
    const theirs = await createCustomer(bayo, { id: newObjectId(), name: "Bayo's buyer", type: "other" });
    expect(await refusal(createCustomer(ada, { id: theirs.id, name: "Grill", type: "other" }))).toEqual({
      status: 409,
      code: "id_taken",
      field: "id",
    });
    // The tenant guard holds: Ada never sees Bayo's customer, and it isn't changed.
    expect(await getCustomer(ada.businessId, theirs.id)).toBeNull();
    expect((await getCustomer(bayo.businessId, theirs.id))!.name).toBe("Bayo's buyer");
    expect((await listCustomers(ada.businessId)).map((c) => c.name)).not.toContain("Grill");
  });

  it("still refuse a taken name for a new id", async () => {
    const { ada } = await twoBusinesses();
    await createCustomer(ada, { name: "Mama Ngozi", type: "other" });
    expect(await refusal(createCustomer(ada, { id: newObjectId(), name: "mama ngozi", type: "other" }))).toMatchObject({
      status: 409,
      code: "duplicate",
      field: "name",
    });
  });

  it("make the supplier's id the same way", async () => {
    const { ada, bayo } = await twoBusinesses();
    const id = newObjectId();
    expect((await createSupplier(ada, { id, name: "Feed mill" })).id).toBe(id);
    expect((await createSupplier(ada, { id, name: "Feed mill" })).id).toBe(id);
    expect(await listSuppliers(ada.businessId)).toHaveLength(1);
    expect(await refusal(createSupplier(bayo, { id, name: "Vet" }))).toMatchObject({ status: 409, code: "id_taken" });
    expect(await refusal(createSupplier(ada, { id: "x", name: "Vet" }))).toMatchObject({ code: "invalid_id" });
  });

  it("make a contract's id, so one saved on the phone and sent twice is written once", async () => {
    const { ada } = await twoBusinesses();
    const grill = await createCustomer(ada, { id: newObjectId(), name: "The Grill", type: "lounge" });
    const terms = {
      id: newObjectId(),
      customerId: grill.id,
      pricing: "perKg",
      priceKobo: 320_000,
      minBirds: null,
      minPer: "week",
      deliveryEvery: "weekly",
      termsDays: 14,
      startDate: TODAY,
      endDate: "2027-12-25",
      notes: "",
      activate: true,
    };
    const first = await createContract(ada, terms, TODAY);
    const again = await createContract(ada, terms, TODAY);
    expect(again.id).toBe(first.id);
    expect(again.number).toBe(first.number);
    expect(await listContracts(ada.businessId, { today: TODAY })).toHaveLength(1);
  });
});
