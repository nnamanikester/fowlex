import { describe, expect, it } from "vitest";

import { termsLine, validateCustomer } from "./rules";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  listCustomers,
  pageCustomers,
  setCustomerStatus,
  updateCustomer,
  walkInCustomer,
} from "./service";
import { getSettings } from "@/lib/settings/service";
import { CustomerModel } from "@/models/customer";
import { Types } from "mongoose";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** An owner on a farm of their own business, seated. */
const someone = async () => {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const grill = {
  name: "  The Grill   Lounge ",
  type: "lounge",
  contactName: "Chidi",
  phone: "0803 123 4567",
  email: " Orders@Grill.ng ",
  address: "12 Allen Avenue, Ikeja",
  creditLimitKobo: 200_000_000,
  termsDays: 14,
  notes: "",
};

describe("customers", () => {
  it("adds a restaurant with 14-day terms and a ₦2,000,000 limit, tidied", async () => {
    const owner = await someone();
    const c = await createCustomer(owner, { ...grill, type: "restaurant" });
    expect(c).toMatchObject({
      name: "The Grill Lounge",
      type: "restaurant",
      phone: "+2348031234567",
      email: "orders@grill.ng",
      creditLimitKobo: 200_000_000,
      termsDays: 14,
      status: "active",
      hasLogin: false,
    });
    expect(await getCustomer(owner.businessId, c.id)).toEqual(c);
    expect(await getCustomer(owner.businessId, "nope")).toBeNull();
    expect(await getCustomer((await someone()).businessId, c.id)).toBeNull();
  });

  it("starts from the farm's usual terms and no limit when they're left out", async () => {
    const owner = await someone();
    await (await getSettings(owner.businessId)).set({ paymentTermsDays: 7 }).save();
    const c = await createCustomer(owner, { name: "Mama Put", type: "individual" });
    expect(c).toMatchObject({ termsDays: 7, creditLimitKobo: null, phone: "", email: "" });
  });

  it("refuses a nameless, mistyped or repeated customer, naming the field", async () => {
    const owner = await someone();
    await createCustomer(owner, grill);
    expect(await refusal(createCustomer(owner, { ...grill, name: " " }))).toMatchObject({ field: "name" });
    expect(await refusal(createCustomer(owner, { ...grill, name: "x", phone: "123" }))).toMatchObject({
      field: "phone",
    });
    expect(await refusal(createCustomer(owner, { ...grill, name: "y", termsDays: 400 }))).toMatchObject({
      field: "termsDays",
    });
    expect(await refusal(createCustomer(owner, { ...grill, name: "the grill lounge" }))).toEqual({
      status: 409,
      code: "duplicate",
      field: "name",
    });
  });

  it("edits from a fresh form only, archives and brings back, and deletes", async () => {
    const owner = await someone();
    const c = await createCustomer(owner, grill);
    const saved = await updateCustomer(owner, c.id, { ...grill, termsDays: 30 }, c.version);
    expect(saved.termsDays).toBe(30);
    expect(await refusal(updateCustomer(owner, c.id, grill, c.version))).toMatchObject({ code: "stale" });
    expect(await refusal(updateCustomer(owner, c.id, grill, "x"))).toMatchObject({ code: "stale" });

    expect((await setCustomerStatus(owner, c.id, "archived")).status).toBe("archived");
    // Archived, the name is free again; bringing the old one back then clashes.
    const twin = await createCustomer(owner, grill);
    expect(await refusal(setCustomerStatus(owner, c.id, "active"))).toMatchObject({ code: "duplicate" });
    expect(await refusal(setCustomerStatus(owner, c.id, "gone"))).toMatchObject({ field: "status" });
    await deleteCustomer(owner, twin.id);
    expect((await setCustomerStatus(owner, c.id, "active")).status).toBe("active");
    expect((await listCustomers(owner.businessId)).filter((x) => !x.walkIn).map((x) => x.id)).toEqual([c.id]);
    expect(await refusal(deleteCustomer(owner, "nope"))).toMatchObject({ status: 404 });
  });

  it("lists active customers first, A to Z", async () => {
    const owner = await someone();
    const zed = await createCustomer(owner, { ...grill, name: "Zed Hotel" });
    await createCustomer(owner, { ...grill, name: "abuja suya" });
    await setCustomerStatus(owner, zed.id, "archived");
    await createCustomer(owner, { ...grill, name: "Bukka Hut" });
    // Reading never makes the walk-in account: only active ones A to Z, then archived ones.
    expect((await listCustomers(owner.businessId)).map((c) => c.name)).toEqual([
      "abuja suya",
      "Bukka Hut",
      "Zed Hotel",
    ]);
    // Once a walk-in sale makes it, it comes first.
    await walkInCustomer(owner.businessId);
    expect((await listCustomers(owner.businessId)).map((c) => c.name)).toEqual([
      "Walk-in customers",
      "abuja suya",
      "Bukka Hut",
      "Zed Hotel",
    ]);
  });
});

describe("a page of customers", () => {
  const ask = (page = 1, size = 50) => ({ page, size });

  it("pages as the list orders them, with the total, and filters in the database", async () => {
    const owner = await someone();
    const zed = await createCustomer(owner, { ...grill, name: "Zed Hotel", type: "hotel" });
    await createCustomer(owner, { ...grill, name: "abuja suya", type: "restaurant", contactName: "Bola" });
    await setCustomerStatus(owner, zed.id, "archived");
    await createCustomer(owner, { ...grill, name: "Bukka Hut", type: "restaurant", phone: "0705 555 1212" });
    await walkInCustomer(owner.businessId);
    const names = async (filters = {}, page = 1, size = 50) =>
      (await pageCustomers(owner.businessId, filters, ask(page, size))).rows.map((c) => c.name);

    expect(await pageCustomers(owner.businessId, {}, ask(1, 2))).toMatchObject({ total: 4, page: 1, size: 2 });
    expect(await names({}, 1, 2)).toEqual(["Walk-in customers", "abuja suya"]);
    expect(await names({}, 2, 2)).toEqual(["Bukka Hut", "Zed Hotel"]);
    expect(await names({}, 3, 2)).toEqual([]);
    expect(await names({ status: "archived" })).toEqual(["Zed Hotel"]);
    expect(await names({ status: "active", type: "restaurant" })).toEqual(["abuja suya", "Bukka Hut"]);
    // Search: the name, the contact, or the phone's digits however they're typed.
    expect(await names({ q: "BUKKA" })).toEqual(["Bukka Hut"]);
    expect(await names({ q: "bola" })).toEqual(["abuja suya"]);
    expect(await names({ q: "0705 555" })).toEqual(["Bukka Hut"]);
    expect(await names({ q: "+234 705" })).toEqual(["Bukka Hut"]);
    expect(await names({ q: "(.*" })).toEqual([]);
    expect(await names({ ids: [zed.id, "nope"] })).toEqual(["Zed Hotel"]);
    // Another business's page is its own.
    const other = actor({ email: "b@f.com" });
    await seatActors();
    expect((await pageCustomers(other.businessId, {}, ask())).total).toBe(0);
  });

  it("orders the whole list by name, kind or terms, either way, ties kept in one order", async () => {
    const owner = await someone();
    await createCustomer(owner, { ...grill, name: "Zed Hotel", type: "hotel", termsDays: 30 });
    await createCustomer(owner, { ...grill, name: "abuja suya", type: "restaurant", termsDays: 7 });
    await createCustomer(owner, { ...grill, name: "Bukka Hut", type: "restaurant", termsDays: 14 });
    const names = async (sort: "name" | "type" | "terms", dir: 1 | -1, filters = {}) =>
      (await pageCustomers(owner.businessId, { ...filters, sort: { sort, dir } }, ask())).rows.map((c) => c.name);
    expect(await names("name", 1)).toEqual(["abuja suya", "Bukka Hut", "Zed Hotel"]);
    expect(await names("name", -1)).toEqual(["Zed Hotel", "Bukka Hut", "abuja suya"]);
    // Then by name within a kind.
    expect(await names("type", 1)).toEqual(["Zed Hotel", "abuja suya", "Bukka Hut"]);
    expect(await names("type", -1)).toEqual(["Bukka Hut", "abuja suya", "Zed Hotel"]);
    expect(await names("terms", 1)).toEqual(["abuja suya", "Bukka Hut", "Zed Hotel"]);
    expect(await names("terms", -1)).toEqual(["Zed Hotel", "Bukka Hut", "abuja suya"]);
    expect(await names("name", 1, { type: "restaurant" })).toEqual(["abuja suya", "Bukka Hut"]);

    // Many with the same name and terms: pages never repeat or skip one.
    await CustomerModel.collection.insertMany(
      Array.from({ length: 25 }, () => ({
        businessId: new Types.ObjectId(owner.businessId),
        name: "Same",
        type: "other",
        termsDays: 7,
        status: "active",
        walkIn: false,
        deletedAt: null,
      })),
    );
    for (const dir of [1, -1] as const) {
      const seen: string[] = [];
      for (let page = 1; page <= 6; page++)
        seen.push(
          ...(await pageCustomers(owner.businessId, { sort: { sort: "terms", dir } }, ask(page, 5))).rows.map(
            (c) => c.id,
          ),
        );
      expect(seen).toHaveLength(28);
      expect(new Set(seen).size).toBe(28);
    }
  });

  it("opens the first page of 10,000 customers in under a second", async () => {
    const owner = await someone();
    await CustomerModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(owner.businessId),
        name: `Customer ${String(i).padStart(5, "0")}`,
        type: "restaurant",
        contactName: "",
        phone: "",
        email: "",
        address: "",
        creditLimitKobo: null,
        termsDays: 7,
        notes: "",
        status: i % 10 ? "active" : "archived",
        userId: null,
        walkIn: false,
        deletedAt: null,
        __v: 0,
      })),
    );
    await CustomerModel.syncIndexes();
    const started = performance.now();
    const page = await pageCustomers(owner.businessId, {}, ask());
    const active = await pageCustomers(owner.businessId, { status: "active", q: "customer 09" }, ask());
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows[0].name).toBe("Customer 00001");
    expect(active.total).toBe(900);
  }, 60_000);
});

describe("customer rules", () => {
  it("checks every field and words the terms", () => {
    expect(
      validateCustomer({
        name: "x".repeat(121),
        type: "bank",
        contactName: 3,
        phone: 1,
        email: "nope",
        address: "x".repeat(301),
        notes: 1,
        creditLimitKobo: -1,
        termsDays: 1.5,
      }),
    ).toEqual({
      name: expect.any(String),
      type: expect.any(String),
      contactName: expect.any(String),
      phone: expect.any(String),
      email: expect.any(String),
      address: expect.any(String),
      notes: expect.any(String),
      creditLimitKobo: expect.any(String),
      termsDays: expect.any(String),
    });
    expect(validateCustomer({ ...grill, email: 4 })).toHaveProperty("email");
    expect([0, 1, 14].map(termsLine)).toEqual(["Pays on delivery", "Pays in 1 day", "Pays in 14 days"]);
  });
});
