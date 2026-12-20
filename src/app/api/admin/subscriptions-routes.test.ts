import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as refund } from "./businesses/[id]/payments/[paymentId]/refund/route";
import { POST as checkPayments } from "./businesses/[id]/payments/check/route";
import { POST as manage } from "./businesses/[id]/subscription/route";
import { GET as desk } from "./subscriptions/desk/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { monthlyKobo } from "@/lib/billing/admin";
import { billingOverview } from "@/lib/billing/checkout";
import { renewDue } from "@/lib/billing/renewals";
import { monthsOn } from "@/lib/billing/status";
import { businessReadOnly, subscriptionOf } from "@/lib/billing/subscriptions";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { SubscriptionModel } from "@/models/subscription";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

const DAY = 86_400_000;
const post = (body: unknown) =>
  new Request("https://admin.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (query = "") => desk(new Request(`https://admin.fowlex.com/api/subscriptions/desk${query}`));
const REASON = "Asked by the owner on a call";

beforeEach(async () => {
  jar.clear();
  await plansMigration.up({ dryRun: false, log: () => {} });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A business called `name` on `plan`, `status`, its period ending in 10 days. */
async function business(name: string, { plan = "starter", status = "active", interval = "monthly", farms = 1 } = {}) {
  const a = actor({ email: `${new Types.ObjectId()}@f.com` });
  await seatActors();
  const p = (await currentPlan(plan))!;
  await BusinessModel.updateOne({ _id: a.businessId }, { name, planId: p.id });
  const end = new Date(Date.now() + 10 * DAY);
  await SubscriptionModel.create({
    businessId: a.businessId,
    planId: p.id,
    status: status as "active",
    interval: interval as "monthly",
    farmsPaidFor: farms,
    currentPeriodStart: new Date(end.getTime() - 30 * DAY),
    currentPeriodEnd: end,
    trialEndsAt: status === "trialing" ? end : null,
    nextChargeAt: end,
    authorizationCode: "AUTH_abc123",
    card: { last4: "4081", brand: "visa", email: a.email },
  });
  return a;
}

describe("subscriptions in the console", () => {
  it("lists them with what each brings in a month, filtered by status and name", async () => {
    await business("Harbour Birds", { plan: "growth", farms: 3 });
    await business("Sunrise Poultry", { plan: "pro", interval: "yearly" });
    await business("Green Acres", { status: "trialing" });
    const dealt = await business("Old Friends", { plan: "growth" });
    await DealModel.create({
      businessId: dealt.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date(0),
      reason: "On Fowlex before billing started",
    });
    await signInAs("billing");
    const res = await get();
    expect(res.status).toBe(200);
    const {
      rows,
      strip: { mrrKobo },
      counts,
    } = await res.json();
    expect(rows).toHaveLength(4);
    // Growth with 3 farms ₦80,000 a month, Pro yearly ₦1,200,000 ÷ 12; the trial and the 100% deal bring nothing.
    expect(mrrKobo).toBe(8_000_000 + 10_000_000);
    expect(counts).toMatchObject({ active: 3, trialing: 1, paused: 0 });
    expect(rows.find((r: { business: string }) => r.business === "Green Acres")).toMatchObject({
      monthlyKobo: 0,
      status: "trialing",
    });
    expect((await (await get("?view=trialing")).json()).rows.map((r: { business: string }) => r.business)).toEqual([
      "Green Acres",
    ]);
    expect((await (await get("?q=harb")).json()).rows.map((r: { business: string }) => r.business)).toEqual([
      "Harbour Birds",
    ]);
    expect((await (await get("?view=paused")).json()).rows).toEqual([]);
    expect(monthlyKobo(120_000, "yearly")).toBe(10_000);
    await signInAs("sales");
    expect((await get()).status).toBe(403);
  });

  it("changes plan, interval and farms, trial end and next charge, and gives free months, each audited", async () => {
    const ada = await business("Harbour Birds");
    await signInAs("billing");
    expect(
      (await manage(post({ action: "plan", plan: "growth", interval: "yearly", farms: 3 }), ctx(ada.businessId)))
        .status,
    ).toBe(400);
    const res = await manage(
      post({ action: "plan", plan: "growth", interval: "yearly", farms: 3, reason: REASON }),
      ctx(ada.businessId),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ interval: "yearly", farmsPaidFor: 3 });
    const growth = (await currentPlan("growth"))!;
    expect(String((await subscriptionOf(ada.businessId))!.planId)).toBe(growth.id);
    expect(String((await BusinessModel.findOne({ _id: ada.businessId }).lean())!.planId)).toBe(growth.id);
    const audit = (await AdminAuditModel.findOne({ action: "subscription.change", kind: "plan" }).lean())!;
    expect(audit).toMatchObject({ reason: REASON });
    expect(audit.before).toMatchObject({ interval: "monthly", farmsPaidFor: 1 });
    expect(audit.after).toMatchObject({ interval: "yearly", farmsPaidFor: 3 });

    const next = new Date(Date.now() + 40 * DAY);
    await manage(post({ action: "dates", nextChargeAt: next.toISOString(), reason: REASON }), ctx(ada.businessId));
    expect((await subscriptionOf(ada.businessId))!.currentPeriodEnd).toEqual(next);
    await manage(post({ action: "free_months", months: 2, reason: REASON }), ctx(ada.businessId));
    const after = (await subscriptionOf(ada.businessId))!;
    // Two months on from the charge date, whatever today is: the same day, or that month's last.
    expect(after.currentPeriodEnd).toEqual(monthsOn(next, 2));
    expect(after.nextChargeAt).toEqual(after.currentPeriodEnd);

    const trial = await business("Green Acres", { status: "trialing" });
    const end = new Date(Date.now() + 20 * DAY);
    await manage(post({ action: "dates", trialEndsAt: end.toISOString(), reason: REASON }), ctx(trial.businessId));
    expect((await subscriptionOf(trial.businessId))!).toMatchObject({ trialEndsAt: end, currentPeriodEnd: end });

    // Refused: a past day, a trial end on a paid subscription, a next charge on a trial, free months on a trial, nonsense.
    const refused = async (body: Record<string, unknown>, id = ada.businessId) =>
      (await manage(post({ reason: REASON, ...body }), ctx(id))).status;
    expect(await refused({ action: "dates", nextChargeAt: "2020-01-01" })).toBe(400);
    expect(await refused({ action: "dates", trialEndsAt: end.toISOString() })).toBe(409);
    expect(await refused({ action: "dates", nextChargeAt: end.toISOString() }, trial.businessId)).toBe(409);
    expect(await refused({ action: "free_months", months: 2 }, trial.businessId)).toBe(409);
    expect(await refused({ action: "free_months", months: 0 })).toBe(400);
    expect(await refused({ action: "plan", plan: "nope", interval: "monthly", farms: 1 })).toBe(400);
    expect(await refused({ action: "plan", plan: "growth", interval: "weekly", farms: 1 })).toBe(400);
    expect(await refused({ action: "plan", plan: "growth", interval: "monthly", farms: 0 })).toBe(400);
    expect(await refused({ action: "teleport" })).toBe(400);
    expect(await refused({ action: "pause" }, String(new Types.ObjectId()))).toBe(404);
    await signInAs("support");
    expect(await refused({ action: "pause" })).toBe(403);
  });

  it("pauses (no renewal, full use) and resumes; cancels now or at the period's end", async () => {
    mockPaystack();
    const ada = await business("Harbour Birds");
    await signInAs("billing");
    await manage(post({ action: "pause", reason: REASON }), ctx(ada.businessId));
    expect((await manage(post({ action: "pause", reason: REASON }), ctx(ada.businessId))).status).toBe(409);
    expect((await (await get("?view=paused")).json()).rows).toHaveLength(1);
    // Its period ends while paused: not charged, still working.
    const later = new Date(Date.now() + 20 * DAY);
    expect(await renewDue(later)).toBe(0);
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId })).toBe(0);
    expect(await businessReadOnly(ada.businessId, later)).toBe(false);
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { currentPeriodEnd: new Date(Date.now() - DAY) });
    await manage(post({ action: "resume", reason: REASON }), ctx(ada.businessId));
    const resumed = (await subscriptionOf(ada.businessId))!;
    expect(resumed.pausedAt).toBeNull();
    expect(resumed.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await manage(post({ action: "resume", reason: REASON }), ctx(ada.businessId))).status).toBe(409);
    // Resumed before its period's end: it keeps it.
    await manage(post({ action: "free_months", months: 1, reason: REASON }), ctx(ada.businessId));
    const end = (await subscriptionOf(ada.businessId))!.currentPeriodEnd;
    await manage(post({ action: "pause", reason: REASON }), ctx(ada.businessId));
    await manage(post({ action: "resume", reason: REASON }), ctx(ada.businessId));
    expect((await subscriptionOf(ada.businessId))!.currentPeriodEnd).toEqual(end);

    await manage(post({ action: "cancel", when: "period_end", reason: REASON }), ctx(ada.businessId));
    expect((await subscriptionOf(ada.businessId))!).toMatchObject({ cancelAtPeriodEnd: true, status: "active" });
    await manage(post({ action: "cancel", when: "now", reason: REASON }), ctx(ada.businessId));
    expect((await subscriptionOf(ada.businessId))!.status).toBe("cancelled");
    expect(await businessReadOnly(ada.businessId)).toBe(true);
    expect(
      (await manage(post({ action: "cancel", when: "period_end", reason: REASON }), ctx(ada.businessId))).status,
    ).toBe(409);
    expect((await manage(post({ action: "pause", reason: REASON }), ctx(ada.businessId))).status).toBe(409);
  });

  it("a refund from the console reaches Paystack once, and shows on the business's billing page", async () => {
    const calls = mockPaystack();
    const ada = await business("Harbour Birds");
    const payment = await BillingPaymentModel.create({
      businessId: ada.businessId,
      reference: "bill_abc",
      kind: "subscription",
      status: "success",
      amountKobo: 2_687_500,
      paidAt: new Date(),
    });
    const refunds = () => calls.filter((c) => c.url.endsWith("/refund"));
    const send = (body: Record<string, unknown>, id = String(payment._id)) =>
      refund(post({ reason: "Charged twice by mistake", ...body }), {
        params: Promise.resolve({ id: ada.businessId, paymentId: id }),
      });

    await signInAs("support");
    expect((await send({ key: "k-000001", amountKobo: 1_000_000 })).status).toBe(403);
    await signInAs("billing");
    const res = await send({ key: "k-000001", amountKobo: 1_000_000 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ amountKobo: 1_000_000, status: "sent", already: false });
    // The same refund asked again (a double click): Paystack is asked once.
    expect(await (await send({ key: "k-000001", amountKobo: 1_000_000 })).json()).toMatchObject({ already: true });
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0].body).toEqual({ transaction: "bill_abc", amount: 1_000_000 });

    // It shows on the business's billing page.
    const page = await billingOverview(ada.businessId);
    expect(page.payments.find((p) => p.reference === "bill_abc")).toMatchObject({
      refundedKobo: 1_000_000,
      status: "success",
    });

    // Never more than what's left; the rest in full marks it refunded.
    expect((await send({ key: "k-000002", amountKobo: 2_000_000 })).status).toBe(400);
    expect((await send({ key: "k-000003" })).status).toBe(200);
    expect(refunds().at(-1)!.body).toEqual({ transaction: "bill_abc" });
    expect((await billingOverview(ada.businessId)).payments[0]).toMatchObject({
      status: "refunded",
      refundedKobo: 2_687_500,
    });
    expect((await send({ key: "k-000004", amountKobo: 1 })).status).toBe(409);
    expect(await AdminAuditModel.countDocuments({ action: "refund.issue" })).toBe(2);

    // Paystack refusing: nothing counted as given back.
    const other = await BillingPaymentModel.create({
      businessId: ada.businessId,
      reference: "bill_def",
      status: "success",
      amountKobo: 500_000,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(JSON.stringify({ status: false, message: "Refund not allowed" }), { status: 400 }),
      ),
    );
    expect((await send({ key: "k-000005" }, String(other._id))).status).toBeGreaterThanOrEqual(400);
    expect((await BillingPaymentModel.findById(other._id).lean())!).toMatchObject({
      refundedKobo: 0,
      status: "success",
    });
    expect((await BillingPaymentModel.findById(other._id).lean())!.refunds[0]).toMatchObject({ status: "failed" });
    // No key, a short reason, another business's payment.
    expect((await send({})).status).toBe(400);
    expect(
      (
        await refund(post({ key: "k-000006", reason: "short" }), {
          params: Promise.resolve({ id: ada.businessId, paymentId: String(other._id) }),
        })
      ).status,
    ).toBe(400);
    expect((await send({ key: "k-000007" }, String(new Types.ObjectId()))).status).toBe(404);
  });

  it("checks waiting payments with Paystack, one or all, and settles each once", async () => {
    const answers: Record<string, Record<string, unknown>> = {
      bill_paid: { amount: 2_687_500 },
      bill_failed: { status: "failed", amount: 2_687_500 },
      bill_waiting: { status: "ongoing", amount: 2_687_500 },
    };
    const calls = mockPaystack({ verify: (reference) => answers[reference] ?? {} });
    const ada = await business("Harbour Birds");
    const starter = (await currentPlan("starter"))!;
    const waiting = (reference: string, businessId = ada.businessId) =>
      BillingPaymentModel.create({
        businessId,
        reference,
        kind: "subscription",
        method: "checkout",
        status: "pending",
        planId: starter.id,
        interval: "monthly",
        farms: 1,
        amountKobo: 2_687_500,
      });
    const paid = await waiting("bill_paid");
    await waiting("bill_failed");
    await waiting("bill_waiting");
    const send = (body: Record<string, unknown>, id = ada.businessId) =>
      checkPayments(post(body), { params: Promise.resolve({ id }) });
    const verifies = () => calls.filter((c) => c.url.includes("/transaction/verify/"));

    await signInAs("support");
    expect((await send({})).status).toBe(403);
    await signInAs("treasury");

    // One: only that payment is asked about.
    const one = await send({ paymentId: String(paid._id) });
    expect(one.status).toBe(200);
    expect(await one.json()).toEqual({
      checked: [{ id: String(paid._id), reference: "bill_paid", status: "success" }],
    });
    expect(verifies()).toHaveLength(1);
    expect((await BillingPaymentModel.findById(paid._id).lean())!.status).toBe("success");

    // All: every one still waiting, settled as the webhook would; the paid one isn't asked again.
    const all = await (await send({})).json();
    expect(all.checked.map((c: { reference: string; status: string }) => [c.reference, c.status])).toEqual([
      ["bill_failed", "failed"],
      ["bill_waiting", "pending"],
    ]);
    expect(verifies()).toHaveLength(3);
    // Checking a settled one again asks Paystack nothing and changes nothing.
    expect(await (await send({ paymentId: String(paid._id) })).json()).toMatchObject({
      checked: [{ status: "success" }],
    });
    expect(verifies()).toHaveLength(3);
    expect(await AdminAuditModel.countDocuments({ action: "payments.check" })).toBe(3);

    // Paystack not answering for one: it stays waiting, and the rest are still checked.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Paystack is down");
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await (await send({})).json()).toMatchObject({ checked: [{ reference: "bill_waiting", status: "error" }] });

    // Another business's payment, or no such payment: not found.
    const other = await business("Other Birds");
    const theirs = await waiting("bill_theirs", other.businessId);
    expect((await send({ paymentId: String(theirs._id) })).status).toBe(404);
    expect((await send({ paymentId: "not-an-id" })).status).toBe(404);
    expect((await send({}, "not-an-id")).status).toBe(404);
    // Nothing waiting: nothing to check.
    const settled = await business("Settled Birds");
    expect(await (await send({}, settled.businessId)).json()).toEqual({ checked: [] });
  });
});
