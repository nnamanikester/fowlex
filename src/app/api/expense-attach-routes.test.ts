import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as attach } from "./expenses/[id]/attach/route";
import { GET as attachable } from "./expenses/attachable/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { today } from "@/lib/dates";
import { createExpense } from "@/lib/expenses/service";
import { createItem } from "@/lib/inventory/items";
import { StockMovementModel } from "@/models/stock-movement";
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

const BASE = "https://app.fowlex.com";
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function farmWithVet() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: "ada@fowlex.com", name: "Ada", role: "owner" });
  const owner: CurrentUser = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role: "owner",
  };
  const drug = await createItem(owner, { name: "Amprolium", category: "medication", unit: "sachet" });
  // Given to a batch (through its health record) before the purchase was recorded.
  await StockMovementModel.create({
    farmId: f._id,
    createdBy: user.id,
    itemId: drug.id,
    type: "usage",
    date: today(),
    quantity: -4,
  });
  const { expense } = await createExpense(owner, {
    date: today(),
    category: "medication",
    description: "Drugs from the vet",
    amountKobo: 1_000_000,
    method: "cash",
  });
  return { owner, drug, expense };
}

describe("attaching stock to an expense", () => {
  it("lists what can take it and attaches with no price, for those who record spending", async () => {
    const { owner, drug, expense } = await farmWithVet();
    session.user = owner;
    const list = await attachable();
    expect(list.status).toBe(200);
    expect(((await list.json()) as { id: string }[]).map((e) => e.id)).toEqual([expense.id]);

    const done = await attach(
      new Request(`${BASE}/api/expenses/${expense.id}/attach`, {
        method: "POST",
        body: JSON.stringify({ itemId: drug.id, quantity: 4 }),
      }),
      params(expense.id),
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ amountKobo: 1_000_000, lines: [{ quantity: 4, bulk: true }] });
  });

  it("refuses a farm hand, and a body that isn't one", async () => {
    const { owner, expense } = await farmWithVet();
    session.user = { ...owner, role: "staff" };
    expect((await attachable()).status).toBe(403);
    const hand = await attach(
      new Request(`${BASE}/api/expenses/${expense.id}/attach`, { method: "POST", body: "{}" }),
      params(expense.id),
    );
    expect(hand.status).toBe(403);
    session.user = owner;
    const garbled = await attach(
      new Request(`${BASE}/api/expenses/${expense.id}/attach`, { method: "POST", body: "not json" }),
      params(expense.id),
    );
    expect(garbled.status).toBe(400);
  });
});
