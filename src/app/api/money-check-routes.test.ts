import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as markChecked } from "./money-check/checked/route";
import { POST as fixGap } from "./money-check/fix/route";
import { GET as findGaps } from "./money-check/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createItem } from "@/lib/inventory/items";
import { makeFarm } from "@/test/farm";
import { StockMovementModel } from "@/models/stock-movement";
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
const req = (method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });

/** An owner's farm with opening stock and a count gain recorded before either became spending. */
async function farm() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: "owner@fowlex.com", name: "Ada", role: "owner" });
  session.user = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role: "owner",
  };
  const feed = await createItem(session.user, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
  const base = { farmId: f._id, createdBy: user._id, itemId: feed.id, date: "2026-11-01" };
  const opening = await StockMovementModel.create({ ...base, type: "opening", quantity: 4, unitCostKobo: 1_000_000 });
  const gain = await StockMovementModel.create({ ...base, type: "adjustment", quantity: 1 });
  return { opening, gain };
}

describe("money check routes", () => {
  it("lists the gaps, puts one right, marks one checked; staff and sales can't", async () => {
    const { opening, gain } = await farm();
    const listed = await findGaps();
    expect(listed.status).toBe(200);
    expect((await listed.json()).map((g: { kind: string }) => g.kind).sort()).toEqual(["gain", "opening"]);

    const fixed = await fixGap(req("POST", "/api/money-check/fix", { key: `opening:${opening._id}`, paidBy: "cash" }));
    expect(fixed.status).toBe(201);
    expect(await fixed.json()).toMatchObject({ amountKobo: 4_000_000 });
    expect((await markChecked(req("POST", "/api/money-check/checked", { key: `gain:${gain._id}` }))).status).toBe(204);
    expect(await (await findGaps()).json()).toEqual([]);

    expect((await fixGap(req("POST", "/api/money-check/fix", {}))).status).toBe(400);
    expect((await markChecked(req("POST", "/api/money-check/checked", { key: 3 }))).status).toBe(400);
    expect((await fixGap(new Request(`${BASE}/api/money-check/fix`, { method: "POST", body: "{oops" }))).status).toBe(
      400,
    );
    expect(
      (await markChecked(new Request(`${BASE}/api/money-check/checked`, { method: "POST", body: "{oops" }))).status,
    ).toBe(400);

    for (const role of ["staff", "sales"] as const) {
      session.user = { ...session.user!, role };
      expect((await findGaps()).status).toBe(403);
      expect((await fixGap(req("POST", "/api/money-check/fix", { key: "x" }))).status).toBe(403);
      expect((await markChecked(req("POST", "/api/money-check/checked", { key: "x" }))).status).toBe(403);
    }
  });
});
