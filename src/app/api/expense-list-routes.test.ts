import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getExpense } from "./expenses/[id]/route";
import { GET as listExpenses, POST as createExpense } from "./expenses/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { makeFarm } from "@/test/farm";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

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

const BASE = "https://app.fowlex.com";
const get = (path: string) => new Request(`${BASE}${path}`);
const post = (path: string, body: unknown) =>
  new Request(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body) });
const one = (id: string) => getExpense(get(`/api/expenses/${id}`), { params: Promise.resolve({ id }) });

async function signIn(role: "owner" | "staff" = "owner") {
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
}

const spend = (fields: Record<string, unknown>) =>
  createExpense(
    post("/api/expenses", {
      category: "transport",
      amountKobo: 100_000,
      method: "cash",
      date: "2026-12-01",
      ...fields,
    }),
  );

describe("the expenses list API", () => {
  it("answers a page with its total, filtered as asked", async () => {
    await signIn();
    await spend({ description: "Fuel" });
    await spend({ description: "Diesel", date: "2026-12-02", method: "later" });
    await spend({ description: "November fuel", date: "2026-11-20" });

    const all = await listExpenses(get("/api/expenses?size=2"));
    expect(all.status).toBe(200);
    const body = await all.json();
    expect(body).toMatchObject({ total: 3, page: 1, size: 2, amountKobo: 300_000 });
    expect(body.rows.map((e: { description: string }) => e.description)).toEqual(["Diesel", "Fuel"]);

    const owed = await (await listExpenses(get("/api/expenses?show=owed&from=2026-12-01&to=2026-12-31"))).json();
    expect(owed.rows.map((e: { description: string }) => e.description)).toEqual(["Diesel"]);
    const found = await (await listExpenses(get("/api/expenses?q=november"))).json();
    expect(found.total).toBe(1);
    const second = await (await listExpenses(get("/api/expenses?size=2&page=2"))).json();
    expect(second.rows.map((e: { description: string }) => e.description)).toEqual(["November fuel"]);
  });

  it("refuses a page, size, day or show that can't be, on its field", async () => {
    await signIn();
    for (const [query, field] of [
      ["page=0", "page"],
      ["size=500", "size"],
      ["from=yesterday", "from"],
      ["to=2026-13-45", "to"],
      ["show=everything", "show"],
    ]) {
      const res = await listExpenses(get(`/api/expenses?${query}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid", field } });
    }
  });

  it("opens one expense as it is now, and says when it isn't there", async () => {
    await signIn();
    const made = await (await spend({ description: "Fuel" })).json();
    const res = await one(made.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: made.id, description: "Fuel" });
    expect((await one("nope")).status).toBe(404);
  });

  it("is for those who may read expenses", async () => {
    await signIn("staff");
    expect((await listExpenses(get("/api/expenses"))).status).toBe(403);
  });
});
