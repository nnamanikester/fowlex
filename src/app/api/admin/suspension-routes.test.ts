import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as deletion } from "./businesses/[id]/deletion/route";
import { POST as suspension } from "./businesses/[id]/suspension/route";
import { POST as login } from "../auth/login/route";
import { GET as listCustomers } from "../customers/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { getSessionUser } from "@/lib/auth/current-user";
import { SESSION_COOKIE } from "@/lib/auth/jwt";
import { membershipFor, membershipsOf } from "@/lib/auth/memberships";
import { renewDue } from "@/lib/billing/renewals";
import { businessIsOpen, requireOpen, withoutSuspended } from "@/lib/businesses/standing";
import { payLinkUnavailable } from "@/lib/collections/service";
import { createPlan } from "@/lib/plans/service";
import { shopUnavailable } from "@/lib/shop/service";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { ALL_BUSINESSES, currentBusiness } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { CustomerModel } from "@/models/customer";
import { DataDeletionModel } from "@/models/data-deletion";
import { InvoiceModel } from "@/models/invoice";
import { SettingsModel } from "@/models/settings";
import { SubscriptionModel } from "@/models/subscription";
import { makePlatformUser } from "@/test/admin";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
const host = vi.hoisted(() => ({ value: "admin.fowlex.com" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string | { name: string; value: string }, value?: string) =>
      typeof name === "string" ? jar.set(name, value ?? "") : jar.set(name.name, name.value),
  }),
  headers: async () => new Headers({ host: host.value }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  host.value = "admin.fowlex.com";
});

const PASSWORD = "a-long-farm-password";
const REASON = "Reported for card fraud by Paystack";
const console_ = (body: unknown) =>
  new Request("https://admin.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com`, name: "Ada Obi" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** Harbour Birds, its owner Chika (who can sign in), and a customer of it. */
async function harbour() {
  const { actor: owner } = await seatMember(actor({ role: "owner", name: "Chika Eze", email: "chika@harbour.ng" }), {
    password: PASSWORD,
  });
  await BusinessModel.updateOne({ _id: owner.businessId }, { name: "Harbour Birds" }).setOptions(ALL_BUSINESSES);
  await CustomerModel.create({ businessId: owner.businessId, name: "Mama Chidi", type: "individual", termsDays: 0 });
  return owner;
}

/** Signs in to the app as Chika: the status, and the session cookie kept for the next requests. */
async function chikaSignsIn() {
  host.value = "app.fowlex.com";
  const res = await login(
    new Request("https://app.fowlex.com/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "chika@harbour.ng", password: PASSWORD }),
    }),
  );
  const cookie = res.headers.get("set-cookie");
  if (cookie?.startsWith(`${SESSION_COOKIE}=`))
    jar.set(SESSION_COOKIE, decodeURIComponent(cookie.split(";")[0].split("=").slice(1).join("=")));
  return res;
}

const act = async (businessId: string, body: Record<string, unknown>) => {
  host.value = "admin.fowlex.com";
  return suspension(console_(body), ctx(businessId));
};

describe("suspending and restoring a business (plan step 7.5)", () => {
  it("a suspended business's users can't sign in, and restoring lets them back with nothing lost", async () => {
    const owner = await harbour();
    // Signed in before: a session already open.
    expect((await chikaSignsIn()).status).toBe(200);
    expect((await getSessionUser())?.id).toBe(owner.id);

    await signInAs("super_admin");
    const suspended = await act(owner.businessId, { action: "suspend", reason: REASON });
    expect(suspended.status).toBe(200);
    expect(await suspended.json()).toMatchObject({
      status: "suspended",
      suspension: { byName: "Ada Obi", reason: REASON },
    });

    // The open session ends at once, and signing in again is refused, calmly.
    host.value = "app.fowlex.com";
    expect(await getSessionUser()).toBeNull();
    expect((await listCustomers(new Request("https://app.fowlex.com/api/customers"))).status).toBe(401);
    jar.delete(SESSION_COOKIE);
    const refused = await chikaSignsIn();
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toMatchObject({ code: "suspended", message: /Nothing in it is lost/ });
    expect(await membershipsOf(owner.accountId)).toEqual([]);
    expect(await membershipFor(owner.accountId, owner.id)).toBeNull();

    // Restored: Chika signs in again, and everything is there.
    expect((await act(owner.businessId, { action: "restore", reason: "Paystack cleared the account" })).status).toBe(
      200,
    );
    expect((await chikaSignsIn()).status).toBe(200);
    expect((await getSessionUser())?.id).toBe(owner.id);
    const customers = await (await listCustomers(new Request("https://app.fowlex.com/api/customers"))).json();
    expect(customers.rows.map((c: { name: string }) => c.name)).toContain("Mama Chidi");
    expect((await BusinessModel.findById(owner.businessId).setOptions(ALL_BUSINESSES).lean())!.suspension).toBeNull();

    // Both are in the admin audit log, with why.
    const audits = await AdminAuditModel.find({ action: "business.suspend" }).sort({ at: 1 }).lean();
    expect(audits.map((a) => [a.kind, a.reason])).toEqual([
      ["suspend", REASON],
      ["restore", "Paystack cleared the account"],
    ]);
  });

  it("shows its customers it's unavailable, refuses their payments and orders, and its jobs leave it be", async () => {
    const owner = await harbour();
    await InvoiceModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      farmId: new Types.ObjectId(owner.farmId),
      payToken: "pay-token-abcdefghijkl",
      number: "INV-1",
      totalKobo: 1_000_000,
      paidKobo: 0,
      deletedAt: null,
    });
    await SettingsModel.collection.updateOne(
      { businessId: new Types.ObjectId(owner.businessId) },
      {
        $set: {
          shopSlug: "harbour",
          defaultPricePerKgKobo: 250_000,
          shopEnabled: true,
          appName: "Harbour Birds",
          businessId: new Types.ObjectId(owner.businessId),
          deletedAt: null,
        },
      },
      { upsert: true },
    );
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({
      businessId: owner.businessId,
      planId: plan.id,
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date(Date.now() - 1000),
    });
    expect(await payLinkUnavailable("pay-token-abcdefghijkl")).toBeNull();
    expect(await shopUnavailable("harbour")).toBeNull();
    await expect(requireOpen(owner.businessId)).resolves.toBeUndefined();

    await signInAs("super_admin");
    const res = await act(owner.businessId, { action: "suspend", reason: REASON });
    expect(await res.json()).toMatchObject({ status: "suspended" });
    expect(await payLinkUnavailable("pay-token-abcdefghijkl")).toBe("Harbour Birds");
    expect(await payLinkUnavailable("no-such-token-abcdefgh")).toBeNull();
    expect(await shopUnavailable("harbour")).toBe("Harbour Birds");
    expect(await businessIsOpen(owner.businessId)).toBe(false);
    await expect(requireOpen(owner.businessId)).rejects.toMatchObject({ status: 403, code: "unavailable" });

    // Jobs: everyBusiness skips it; the billing job's renewals leave its subscription as it is.
    const seen: string[] = [];
    await everyBusiness(async () => {
      seen.push(String(currentBusiness()));
      return 1;
    });
    expect(seen).not.toContain(owner.businessId);
    await renewDue(new Date());
    expect((await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!.status).toBe("active");
    expect(await withoutSuspended([])).toEqual([]);
  });

  it("doesn't charge for the time suspended: its period and dates move on by exactly that time", async () => {
    const owner = await harbour();
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    const end = new Date(Date.now() + 5 * 86_400_000);
    const retry = new Date(Date.now() + 1 * 86_400_000);
    await SubscriptionModel.create({
      businessId: owner.businessId,
      planId: plan.id,
      status: "past_due",
      currentPeriodEnd: end,
      nextChargeAt: end,
      nextRetryAt: retry,
    });
    await signInAs("super_admin");
    await act(owner.businessId, { action: "suspend", reason: REASON });
    // Suspended ten days ago.
    const tenDays = 10 * 86_400_000;
    await BusinessModel.updateOne(
      { _id: owner.businessId },
      { "suspension.at": new Date(Date.now() - tenDays) },
    ).setOptions(ALL_BUSINESSES);
    await act(owner.businessId, { action: "restore", reason: "Paystack cleared the account" });

    const sub = (await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!;
    const movedBy = (after: Date | null | undefined, before: Date) => after!.getTime() - before.getTime();
    expect(Math.abs(movedBy(sub.currentPeriodEnd, end) - tenDays)).toBeLessThan(60_000);
    expect(Math.abs(movedBy(sub.nextChargeAt, end) - tenDays)).toBeLessThan(60_000);
    expect(Math.abs(movedBy(sub.nextRetryAt, retry) - tenDays)).toBeLessThan(60_000);
    // Dates it didn't have stay unset.
    expect(sub.trialEndsAt ?? null).toBeNull();
    expect(sub.graceEndsAt ?? null).toBeNull();
    // Nothing was charged for it.
    expect(await BillingPaymentModel.countDocuments({ businessId: owner.businessId })).toBe(0);
  });

  it("moves nothing for a subscription with no dates, or a suspension that hadn't begun", async () => {
    const owner = await harbour();
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: owner.businessId, planId: plan.id, status: "active" });
    await signInAs("super_admin");
    await act(owner.businessId, { action: "suspend", reason: REASON });
    await act(owner.businessId, { action: "restore", reason: "Paystack cleared the account" });
    expect(
      (await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!.currentPeriodEnd ?? null,
    ).toBeNull();
    // A suspension stamped in the future (a clock out of step): nothing moves back.
    await act(owner.businessId, { action: "suspend", reason: REASON });
    await BusinessModel.updateOne(
      { _id: owner.businessId },
      { "suspension.at": new Date(Date.now() + 86_400_000) },
    ).setOptions(ALL_BUSINESSES);
    await SubscriptionModel.updateOne({ businessId: owner.businessId }, { nextChargeAt: new Date("2027-01-01") });
    await act(owner.businessId, { action: "restore", reason: "Paystack cleared the account" });
    expect((await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!.nextChargeAt).toEqual(
      new Date("2027-01-01"),
    );
    // Suspended before the reason was kept (no suspension recorded): restored, nothing moves.
    await BusinessModel.updateOne({ _id: owner.businessId }, { status: "suspended", suspension: null }).setOptions(
      ALL_BUSINESSES,
    );
    expect((await act(owner.businessId, { action: "restore", reason: "Paystack cleared the account" })).status).toBe(
      200,
    );
    expect((await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!.nextChargeAt).toEqual(
      new Date("2027-01-01"),
    );
  });

  it("asks why, refuses twice, needs the permission, and knows no such business", async () => {
    const owner = await harbour();
    await signInAs("super_admin");
    expect((await act(owner.businessId, { action: "suspend", reason: "short" })).status).toBe(400);
    expect((await act(owner.businessId, { action: "suspend" })).status).toBe(400);
    expect((await act(owner.businessId, { action: "restore", reason: REASON })).status).toBe(409);
    await act(owner.businessId, { action: "suspend", reason: REASON });
    expect((await act(owner.businessId, { action: "suspend", reason: REASON })).status).toBe(409);
    expect((await act(owner.businessId, { action: "nap", reason: REASON })).status).toBe(400);
    expect((await act(String(new Types.ObjectId()), { action: "suspend", reason: REASON })).status).toBe(404);
    expect((await act("not-an-id", { action: "suspend", reason: REASON })).status).toBe(404);
    await BusinessModel.updateOne({ _id: owner.businessId }, { status: "closed" }).setOptions(ALL_BUSINESSES);
    const closed = await act(owner.businessId, { action: "suspend", reason: REASON });
    expect(await closed.json()).toMatchObject({ error: { code: "not_active", message: "It's closed." } });
    await signInAs("billing");
    expect((await act(owner.businessId, { action: "restore", reason: REASON })).status).toBe(403);
  });
});

describe("deleting a business on request", () => {
  it("needs its name typed, waits thirty days, and is audited", async () => {
    const owner = await harbour();
    host.value = "admin.fowlex.com";
    const ask = (body: Record<string, unknown>) =>
      deletion(console_({ action: "request", reason: "The owner asked in writing", ...body }), ctx(owner.businessId));
    await signInAs("support");
    expect((await ask({ confirmName: "Harbour Birds" })).status).toBe(403);
    await signInAs("super_admin");
    expect((await ask({ confirmName: "harbour birds" })).status).toBe(400);
    expect((await ask({})).status).toBe(400);
    const res = await ask({ confirmName: "Harbour Birds" });
    expect(res.status).toBe(201);
    const { scheduledFor } = await res.json();
    const days = Math.round((Date.parse(scheduledFor) - Date.now()) / 86_400_000);
    expect(days).toBe(30);
    expect(await DataDeletionModel.findOne({ businessId: owner.businessId }).lean()).toMatchObject({
      status: "scheduled",
      businessName: "Harbour Birds",
      open: true,
    });
    expect((await ask({ confirmName: "Harbour Birds" })).status).toBe(409);
    expect(await AdminAuditModel.findOne({ action: "data.delete", kind: "request" }).lean()).toMatchObject({
      reason: "The owner asked in writing",
    });
    // Not due yet: confirming waits for its day.
    const early = await deletion(
      console_({ action: "confirm", reason: "The owner asked in writing", confirmName: "Harbour Birds" }),
      ctx(owner.businessId),
    );
    expect(early.status).toBe(409);
  });
});
