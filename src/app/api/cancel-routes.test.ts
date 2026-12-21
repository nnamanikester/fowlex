import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as resume, POST as cancel } from "./billing/cancel/route";
import { GET as listCustomers, POST as addCustomer } from "./customers/route";
import { GET as report } from "./reports/[kind]/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { runBilling } from "@/lib/billing/renewals";
import { subscriptionOf } from "@/lib/billing/subscriptions";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

// The report waits for a request (connection()); here there's none to wait for.
vi.mock("next/server", async (load) => ({
  ...(await load<typeof import("next/server")>()),
  connection: async () => {},
}));

setupTestDb();

const DAY = 86_400_000;
const APP = "https://app.fowlex.com";
const at = (path: string, method: string, body?: unknown) =>
  new Request(`${APP}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const customer = (name: string) => addCustomer(at("/api/customers", "POST", { name, type: "individual" }));
const exported = () =>
  report(at("/api/reports/expenses?format=csv", "GET"), { params: Promise.resolve({ kind: "expenses" }) });

let ada: CurrentUser;
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  await seatActors();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Ada's business paid up on Starter, its period ending `end`, with a card. */
async function paying(end: Date, status: "active" | "trialing" = "active") {
  const starter = (await currentPlan("starter"))!;
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: starter.id });
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: starter.id,
    status,
    currentPeriodStart: new Date(end.getTime() - 30 * DAY),
    currentPeriodEnd: end,
    trialEndsAt: status === "trialing" ? end : null,
    nextChargeAt: end,
    authorizationCode: "AUTH_abc123",
    card: { last4: "4081", brand: "visa", email: ada.email },
  });
}

describe("cancelling", () => {
  it("a cancelled business keeps full use until its period ends, then can only read and export", async () => {
    const calls = mockPaystack();
    const end = new Date(Date.now() + 10 * DAY);
    await paying(end);
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ endsAt: end.toISOString() });
    expect(await subscriptionOf(ada.businessId)).toMatchObject({ cancelAtPeriodEnd: true, nextChargeAt: null });

    // Full use until the period ends.
    expect((await customer("Mama Chidi")).status).toBe(201);
    expect((await exported()).status).toBe(200);

    // The period ends: no charge, cancelled.
    await runBilling(new Date(end.getTime() + 60_000), APP);
    expect(calls.filter((c) => c.url.endsWith("/charge_authorization"))).toHaveLength(0);
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId })).toBe(0);
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { currentPeriodEnd: new Date(Date.now() - 1) });
    expect((await subscriptionOf(ada.businessId))!.status).toBe("cancelled");

    // Now it reads and exports, and changes nothing.
    const refused = await customer("Baba Tunde");
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("read_only");
    const listed = await listCustomers(new Request("https://app.fowlex.com/api/customers"));
    expect(listed.status).toBe(200);
    expect(JSON.stringify(await listed.json())).toContain("Mama Chidi");
    const csv = await exported();
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
  });

  it("can be taken back before the period ends, and renews as before", async () => {
    mockPaystack();
    const end = new Date(Date.now() + 10 * DAY);
    await paying(end);
    await cancel();
    expect((await resume()).status).toBe(200);
    const sub = (await subscriptionOf(ada.businessId))!;
    expect(sub).toMatchObject({ cancelAtPeriodEnd: false });
    expect(sub.nextChargeAt).toEqual(end);
    expect((await resume()).status).toBe(409);
  });

  it("a trial cancelled ends at the trial's end, charging nothing; only a running one can be cancelled", async () => {
    const calls = mockPaystack();
    const end = new Date(Date.now() + 3 * DAY);
    await paying(end, "trialing");
    expect(await (await cancel()).json()).toEqual({ endsAt: end.toISOString() });
    await runBilling(new Date(end.getTime() + 60_000), APP);
    expect(calls).toHaveLength(0);
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ status: "cancelled" });
    expect((await cancel()).status).toBe(409);
    session.user = { ...ada, role: "manager" };
    expect((await cancel()).status).toBe(403);
  });
});
