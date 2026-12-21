import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as listTemplates } from "./contract-templates/route";
import { GET as listContracts } from "./contracts/route";
import { GET as listSuppliers } from "./suppliers/route";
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
});
