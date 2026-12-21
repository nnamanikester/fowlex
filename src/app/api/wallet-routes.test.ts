import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as checkTopUp } from "./wallet/top-up/[id]/route";
import { GET as statement } from "./wallet/statement/route";
import { POST as topUp } from "./wallet/top-up/route";
import { GET as transactionsCsv } from "./wallet/transactions/csv/route";
import { GET as transactions } from "./wallet/transactions/route";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import type { CurrentUser } from "@/lib/auth/current-user";
import { payCharge, resetSimulator } from "@/lib/paystack/simulator";
import { businessWallet } from "@/lib/wallets/service";
import { makeFarm } from "@/test/farm";
import { fundWallet } from "@/test/money";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
});
afterEach(() => vi.unstubAllEnvs());

const BASE = "https://app.fowlex.com";
const req = (method: string, body?: unknown) =>
  new Request(`${BASE}/api/wallet/top-up`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signIn(role: CurrentUser["role"]) {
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

describe("topping up the wallet", () => {
  it("owners start a top-up and check it in; the money lands in their wallet", async () => {
    const owner = await signIn("owner");
    const started = await topUp(req("POST", { amountKobo: 1_000_000, method: "transfer" }));
    expect(started.status).toBe(201);
    const top = await started.json();
    expect(top).toMatchObject({ method: "transfer", status: "waiting" });
    payCharge(top.reference);
    const checked = await checkTopUp(req("GET"), ctx(top.id));
    expect((await checked.json()).status).toBe("paid");
    expect((await businessWallet(owner.businessId)).balance).toBeGreaterThan(0);
    // A body that isn't JSON is no amount.
    expect((await topUp(new Request(`${BASE}/x`, { method: "POST", body: "{oops" }))).status).toBe(400);
  });

  it("staff can't, and nobody signed out can", async () => {
    expect((await topUp(req("POST", {}))).status).toBe(401);
    await signIn("staff");
    expect((await topUp(req("POST", { amountKobo: 1_000_000, method: "card" }))).status).toBe(403);
    expect((await checkTopUp(req("GET"), ctx("x"))).status).toBe(403);
  });
});

describe("the wallet page's API", () => {
  it("lists movements and gives the statement as PDF or CSV, to owners and finance only", async () => {
    const owner = await signIn("finance");
    await fundWallet(owner.businessId, 5_000_000);
    const at = (q: string) => new Request(`${BASE}/api/wallet/x${q}`);
    const lines = await (await transactions(at(""))).json();
    expect(lines).toMatchObject({ total: 1, page: 1, size: 50 });
    expect(lines.rows[0]).toMatchObject({ net: 5_000_000, balanceAfter: 5_000_000 });
    expect((await transactions(at("?from=nope"))).status).toBe(400);
    await fundWallet(owner.businessId, 1_000_000, "fund-2");
    const second = await (await transactions(at("?size=1&page=2&kind=deposit&direction=credit"))).json();
    expect(second).toMatchObject({ total: 2, page: 2, size: 1 });
    expect(second.rows).toHaveLength(1);
    expect((await (await transactions(at("?direction=debit"))).json()).total).toBe(0);
    expect(
      (await (await transactions(at("?q=fund-2"))).json()).rows.map((l: { reference: string }) => l.reference),
    ).toEqual(["fund-2"]);
    for (const [query, field] of [
      ["?page=0", "page"],
      ["?size=999", "size"],
      ["?direction=sideways", "direction"],
      ["?sort=balance", "sort"],
      ["?sort=amount&dir=up", "dir"],
    ]) {
      const refused = await transactions(at(query));
      expect(refused.status).toBe(400);
      expect((await refused.json()).error.field).toBe(field);
    }
    const pdf = await statement(at(""));
    expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
    const csv = await statement(at("?format=csv"));
    expect(csv.headers.get("Content-Type")).toContain("text/csv");
    expect(await csv.text()).toContain("Balance at the end");
    const amounts = async (q: string) =>
      (await (await transactions(at(q))).json()).rows.map((l: { amount: number }) => l.amount);
    expect(await amounts("?sort=amount")).toEqual([1_000_000, 5_000_000]);
    expect(await amounts("?sort=amount&dir=desc")).toEqual([5_000_000, 1_000_000]);
    await signIn("manager");
    expect((await transactions(at(""))).status).toBe(403);
    expect((await statement(at(""))).status).toBe(403);
    expect((await transactionsCsv(at(""))).status).toBe(403);
  });

  it("exports every movement the filters, search and order match, not one page", async () => {
    const at = (q: string) => new Request(`${BASE}/api/wallet/transactions/csv${q}`);
    expect((await transactionsCsv(at(""))).status).toBe(401);
    const owner = await signIn("owner");
    const wallet = await businessWallet(owner.businessId);
    const now = new Date();
    await WalletTransactionModel.collection.insertMany(
      Array.from({ length: 130 }, (_, i) => ({
        walletId: wallet._id,
        businessId: wallet.businessId,
        currency: "NGN",
        direction: i % 2 ? "credit" : "debit",
        category: i % 2 ? "payment" : "payout",
        purpose: `Line ${i}`,
        reference: `line-${i}`,
        status: "success",
        amount: 1_000 * (i + 1),
        charge: 0,
        balanceAfter: i,
        settledAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    );
    const csv = await transactionsCsv(at("?direction=credit&sort=amount&dir=desc"));
    expect(csv.status).toBe(200);
    expect(csv.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("Content-Disposition")).toMatch(/^attachment; filename="fowlex-wallet .+\.csv"$/);
    const lines = (await csv.text()).trim().split("\r\n");
    expect(lines[0]).toContain('"When","What","Kind"');
    // Every money-in line (65 of them, more than a page), biggest first.
    expect(lines).toHaveLength(1 + 65);
    expect(lines[1]).toContain('"Line 129"');
    expect(lines[1]).toContain('"Payment in"');
    expect(lines[65]).toContain('"Line 1"');
    expect((await (await transactionsCsv(at("?q=Line%2012"))).text()).trim().split("\r\n")).toHaveLength(1 + 11);
    for (const [query, field] of [
      ["?sort=balance", "sort"],
      ["?from=nope", "from"],
      ["?direction=up", "direction"],
    ]) {
      const refused = await transactionsCsv(at(query));
      expect(refused.status).toBe(400);
      expect((await refused.json()).error.field).toBe(field);
    }
  });
});
