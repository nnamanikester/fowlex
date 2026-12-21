import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as listTemplates } from "./contract-templates/route";
import { GET as contractsCsv } from "./contracts/csv/route";
import { GET as listContracts } from "./contracts/route";
import { GET as suppliersCsv } from "./suppliers/csv/route";
import { GET as listSuppliers } from "./suppliers/route";
import { ContractModel } from "@/models/contract";
import { SupplierModel } from "@/models/supplier";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createContract, createTemplate } from "@/lib/contracts/service";
import { createCustomer } from "@/lib/customers/service";
import { createSupplier } from "@/lib/suppliers/service";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const get = (path: string) => new Request(`https://app.fowlex.com${path}`);
const json = async (r: Response) => ({ status: r.status, body: await r.json() });

async function signIn(role: CurrentUser["role"] = "owner") {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: `${role}@fowlex.com`, name: "Ada", role });
  session.user = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role,
  };
  return session.user;
}

describe("GET /api/suppliers", () => {
  it("answers a page A to Z with the total, filtered in the query; refuses a bad page or filter", async () => {
    const owner = await signIn();
    for (const [name, supplies] of [
      ["Vet Plus", ["drugs"]],
      ["Amo Hatchery", ["chicks"]],
      ["Top Feeds", ["feed"]],
    ] as const)
      await createSupplier(owner, { name, supplies: [...supplies] });

    const first = await json(await listSuppliers(get("/api/suppliers?size=2")));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.body.rows.map((r: { name: string }) => r.name)).toEqual(["Amo Hatchery", "Top Feeds"]);
    const second = await json(await listSuppliers(get("/api/suppliers?size=2&page=2")));
    expect(second.body.rows.map((r: { name: string }) => r.name)).toEqual(["Vet Plus"]);

    const feed = await json(await listSuppliers(get("/api/suppliers?supply=feed")));
    expect(feed.body).toMatchObject({ total: 1, rows: [{ name: "Top Feeds" }] });
    expect((await json(await listSuppliers(get("/api/suppliers?q=vet")))).body.total).toBe(1);
    expect((await json(await listSuppliers(get("/api/suppliers?status=archived")))).body.total).toBe(0);
    expect((await json(await listSuppliers(get("/api/suppliers?status=all")))).body.total).toBe(3);

    expect(await json(await listSuppliers(get("/api/suppliers?page=0")))).toMatchObject({
      status: 400,
      body: { error: { field: "page" } },
    });
    expect((await listSuppliers(get("/api/suppliers?size=500"))).status).toBe(400);
    expect(await json(await listSuppliers(get("/api/suppliers?supply=gold")))).toMatchObject({
      status: 400,
      body: { error: { field: "supply" } },
    });
    expect((await listSuppliers(get("/api/suppliers?status=gone"))).status).toBe(400);
  });

  it("is refused to those who can't read suppliers", async () => {
    await signIn("staff");
    expect((await listSuppliers(get("/api/suppliers"))).status).toBe(403);
    expect((await suppliersCsv(get("/api/suppliers/csv"))).status).toBe(403);
  });

  it("sorts the whole list by a column it can, and refuses one it can't", async () => {
    const owner = await signIn();
    for (const name of ["Vet Plus", "Amo Hatchery", "Top Feeds"]) await createSupplier(owner, { name });
    const down = await json(await listSuppliers(get("/api/suppliers?sort=name&dir=desc&size=2")));
    expect(down.body.rows.map((r: { name: string }) => r.name)).toEqual(["Vet Plus", "Top Feeds"]);
    const rest = await json(await listSuppliers(get("/api/suppliers?sort=name&dir=desc&size=2&page=2")));
    expect(rest.body.rows.map((r: { name: string }) => r.name)).toEqual(["Amo Hatchery"]);
    expect(await json(await listSuppliers(get("/api/suppliers?sort=spent")))).toMatchObject({
      status: 400,
      body: { error: { field: "sort" } },
    });
    expect((await listSuppliers(get("/api/suppliers?sort=name&dir=up"))).status).toBe(400);
  });
});

describe("GET /api/suppliers/csv", () => {
  it("downloads every supplier the filters, search and order match, past a page, with the money", async () => {
    const owner = await signIn();
    const businessId = new Types.ObjectId(owner.businessId);
    await SupplierModel.collection.insertMany(
      Array.from({ length: 120 }, (_, i) => {
        const name = `Feed Mill ${String(i).padStart(3, "0")}`;
        return { businessId, name, nameKey: name.toLowerCase(), supplies: ["feed"], phone: "", bank: null };
      }),
    );
    await createSupplier(owner, { name: "Vet Plus", supplies: ["drugs"] });
    const response = await suppliersCsv(get("/api/suppliers/csv?supply=feed&sort=name&dir=desc&page=2"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-suppliers.csv"');
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines[0]).toContain('"Supplier","Supplies","Phone","Paystack","Spent (₦)","Purchases","Owed (₦)"');
    expect(lines).toHaveLength(1 + 120);
    expect(lines[1]).toBe('"Feed Mill 119","Feed","","No bank",0,0,0,""');
    expect(lines.at(-1)).toContain('"Feed Mill 000"');
    expect(lines.join()).not.toContain("Vet Plus");
  });

  it("refuses a filter or an order it can't use before sending anything", async () => {
    await signIn();
    expect(await json(await suppliersCsv(get("/api/suppliers/csv?show=everything")))).toMatchObject({
      status: 400,
      body: { error: { field: "show" } },
    });
    expect((await suppliersCsv(get("/api/suppliers/csv?sort=owed"))).status).toBe(400);
    expect((await suppliersCsv(get("/api/suppliers/csv?status=gone"))).status).toBe(400);
  });
});

describe("GET /api/contracts and /api/contract-templates", () => {
  it("answer pages with totals, filtered in the query; refuse a bad page or status", async () => {
    const owner = await signIn();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", termsDays: 14 });
    const bukka = await createCustomer(owner, { name: "Bukka Hut", type: "restaurant", termsDays: 7 });
    const terms = { pricing: "perBird", priceKobo: 700_000, minPer: "week", deliveryEvery: "weekly", termsDays: 14 };
    await createContract(owner, { ...terms, customerId: grill.id, startDate: "2026-01-01", endDate: "2099-12-31" });
    await createContract(owner, { ...terms, customerId: bukka.id, startDate: "2026-02-01", endDate: "2099-12-31" });
    for (const name of ["Weekly", "Monthly", "Daily"]) await createTemplate(owner, { ...terms, name, months: 6 });

    const all = await json(await listContracts(get("/api/contracts?size=1")));
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ total: 2, page: 1, size: 1, rows: [{ customerName: "Bukka Hut" }] });
    expect((await json(await listContracts(get(`/api/contracts?customerId=${grill.id}`)))).body).toMatchObject({
      total: 1,
      rows: [{ customerName: "The Grill" }],
    });
    expect((await json(await listContracts(get("/api/contracts?status=draft&q=grill")))).body.total).toBe(1);
    expect((await json(await listContracts(get("/api/contracts?status=active")))).body.total).toBe(0);
    expect((await json(await listContracts(get("/api/contracts?customerId=nope")))).body.total).toBe(0);
    expect((await listContracts(get("/api/contracts?status=lost"))).status).toBe(400);
    expect((await listContracts(get("/api/contracts?page=x"))).status).toBe(400);

    const kept = await json(await listTemplates(get("/api/contract-templates?size=2")));
    expect(kept.body).toMatchObject({ total: 3, size: 2 });
    expect(kept.body.rows.map((t: { name: string }) => t.name)).toEqual(["Daily", "Monthly"]);
    expect((await listTemplates(get("/api/contract-templates?size=0"))).status).toBe(400);
  });

  it("sort the whole list by a column they can, and refuse one they can't", async () => {
    const owner = await signIn();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", termsDays: 14 });
    const terms = { pricing: "perBird", minPer: "week", deliveryEvery: "weekly", termsDays: 14, customerId: grill.id };
    for (const [price, start] of [
      [900_000, "2026-01-01"],
      [700_000, "2026-03-01"],
      [800_000, "2026-02-01"],
    ] as const)
      await createContract(owner, { ...terms, priceKobo: price, startDate: start, endDate: "2099-12-31" });
    const cheap = await json(await listContracts(get("/api/contracts?sort=price&size=2")));
    expect(cheap.body.rows.map((r: { priceKobo: number }) => r.priceKobo)).toEqual([700_000, 800_000]);
    const dear = await json(await listContracts(get("/api/contracts?sort=price&dir=desc&page=2&size=2")));
    expect(dear.body.rows.map((r: { priceKobo: number }) => r.priceKobo)).toEqual([700_000]);
    expect(await json(await listContracts(get("/api/contracts?sort=owed")))).toMatchObject({
      status: 400,
      body: { error: { field: "sort" } },
    });
  });
});

describe("GET /api/contracts/csv", () => {
  it("downloads every contract the filters and order match, past a page", async () => {
    const owner = await signIn();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", termsDays: 14 });
    const base = await createContract(owner, {
      pricing: "perBird",
      priceKobo: 700_000,
      minPer: "week",
      deliveryEvery: "weekly",
      termsDays: 14,
      customerId: grill.id,
      startDate: "2026-01-01",
      endDate: "2026-06-30",
    });
    const stored = (await ContractModel.findById(base.id).lean())!;
    const { _id, ...rest } = stored;
    void _id;
    await ContractModel.collection.insertMany(
      Array.from({ length: 70 }, (_, i) => ({
        ...rest,
        number: `CT-9${String(i).padStart(3, "0")}`,
        priceKobo: 100_000 + i * 1_000,
      })),
    );
    const response = await contractsCsv(get("/api/contracts/csv?status=draft&sort=price&dir=desc&page=3"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-contracts.csv"');
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines[0]).toContain('"Contract","Status","Price (₦)","Minimum","Runs","Delivered","Keeping","Owed (₦)"');
    expect(lines).toHaveLength(1 + 71);
    expect(lines[1]).toBe(`"The Grill ${base.number}","Draft",7000,"","2026-01-01 to 2026-06-30",,"",0`);
    expect(lines.at(-1)).toContain('"The Grill CT-9000","Draft",1000');
    expect((await contractsCsv(get("/api/contracts/csv?status=active"))).status).toBe(200);
    expect((await contractsCsv(get("/api/contracts/csv?health=great"))).status).toBe(400);
    expect((await contractsCsv(get("/api/contracts/csv?sort=customer"))).status).toBe(400);
  });

  it("is refused to those who can't read contracts", async () => {
    await signIn("staff");
    expect((await contractsCsv(get("/api/contracts/csv"))).status).toBe(403);
  });
});
