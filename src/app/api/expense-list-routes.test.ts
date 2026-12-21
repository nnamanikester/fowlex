import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getExpense } from "./expenses/[id]/route";
import { GET as downloadCsv } from "./expenses/csv/route";
import { GET as listExpenses, POST as createExpense } from "./expenses/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { makeFarm } from "@/test/farm";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { ExpenseModel } from "@/models/expense";
import { SupplierModel } from "@/models/supplier";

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

  it("orders the whole list by the column asked, and refuses one it can't sort by", async () => {
    await signIn();
    await spend({ description: "Fuel", amountKobo: 300_000 });
    await spend({ description: "Diesel", amountKobo: 100_000, date: "2026-12-02" });
    await spend({ description: "Oil", amountKobo: 200_000, date: "2026-11-20" });
    const order = async (query: string) =>
      (await (await listExpenses(get(`/api/expenses?${query}`))).json()).rows.map(
        (e: { description: string }) => e.description,
      );
    expect(await order("sort=amount")).toEqual(["Diesel", "Oil", "Fuel"]);
    expect(await order("sort=amount&dir=desc")).toEqual(["Fuel", "Oil", "Diesel"]);
    expect(await order("sort=date&dir=asc")).toEqual(["Oil", "Fuel", "Diesel"]);
    expect(await order("sort=amount&dir=desc&size=1&page=2")).toEqual(["Oil"]);
    for (const [query, field] of [
      ["sort=category", "sort"],
      ["sort=amount&dir=up", "dir"],
    ]) {
      const res = await listExpenses(get(`/api/expenses?${query}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid", field } });
    }
  });

  it("is for those who may read expenses", async () => {
    await signIn("staff");
    expect((await listExpenses(get("/api/expenses"))).status).toBe(403);
  });
});

describe("the expenses list as a CSV", () => {
  const JUNE = "period=custom&from=2026-06-01&to=2026-06-30";
  const csv = async (query: string) => {
    const res = await downloadCsv(get(`/api/expenses/csv?${query}`));
    expect(res.status).toBe(200);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
    return text.trimEnd().split("\r\n");
  };

  it("has every expense the list's filters, search and order match, not just a page", async () => {
    await signIn();
    const me = session.user!;
    const supplier = await SupplierModel.create({
      businessId: me.businessId,
      name: "Feed Mill Ltd",
      nameKey: "feed mill ltd",
    });
    await ExpenseModel.collection.insertMany(
      Array.from({ length: 620 }, (_, i) => ({
        businessId: new Types.ObjectId(me.businessId),
        farmId: new Types.ObjectId(me.farmId),
        number: `EXP-2026-${String(i + 1).padStart(5, "0")}`,
        date: i === 0 ? "2026-07-01" : `2026-06-${String((i % 28) + 1).padStart(2, "0")}`,
        category: i % 2 ? "feed" : "transport",
        description: i === 1 ? "=HYPERLINK(1)" : `Item ${i}`,
        payeeName: "Musa",
        notes: "",
        supplierId: i === 3 ? supplier._id : null,
        batchId: null,
        lines: [],
        amountKobo: (i + 1) * 100,
        method: "cash",
        paymentStatus: i % 5 ? "paid" : "unpaid",
        paidOn: null,
        approval: "approved",
        createdAt: new Date(Date.UTC(2026, 5, 1, 0, 0, i)),
        deletedAt: null,
      })),
    );
    const all = await csv(JUNE);
    expect(all[0]).toBe(
      '﻿"Expense","Number","Date","Category","Paid to","Batch","Farm","Amount","Status","Paid on","Notes"',
    );
    // July's one is outside the period: the other 619, more than any page.
    expect(all).toHaveLength(1 + 619);
    expect(all.join("\n")).toContain(`"'=HYPERLINK(1)"`);
    expect(all.find((l) => l.includes("EXP-2026-00004"))).toContain('"Feed Mill Ltd","Shared","Fowlex Farms"');

    const feedByAmount = await csv(`${JUNE}&category=feed&sort=amount&dir=desc`);
    expect(feedByAmount).toHaveLength(1 + 310);
    expect(feedByAmount[1]).toContain('"EXP-2026-00620"');
    expect(feedByAmount[1]).toContain("620");
    expect(feedByAmount.at(-1)).toContain('"EXP-2026-00002"');

    const owed = await csv(`${JUNE}&show=owed&q=item`);
    expect(owed.slice(1).every((l) => l.includes('"Owed"'))).toBe(true);
    expect(owed).toHaveLength(1 + 123);
  });

  it("refuses an order it can't sort by, and is for those who may read expenses", async () => {
    expect((await downloadCsv(get("/api/expenses/csv"))).status).toBe(401);
    await signIn();
    const bad = await downloadCsv(get("/api/expenses/csv?sort=payee"));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { field: "sort" } });
    expect((await downloadCsv(get("/api/expenses/csv?show=all"))).status).toBe(400);
    await signIn("staff");
    expect((await downloadCsv(get("/api/expenses/csv"))).status).toBe(403);
  });
});
