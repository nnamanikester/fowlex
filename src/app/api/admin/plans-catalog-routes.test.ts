import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as archive } from "./plans/[key]/archive/route";
import { POST as preview } from "./plans/[key]/preview/route";
import { GET as one, PATCH as edit } from "./plans/[key]/route";
import { GET as catalog } from "./plans/route";
import { POST as manage } from "./businesses/[id]/subscription/route";
import { GET as subscriptions } from "./subscriptions/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { subscriptionBook } from "@/lib/billing/book";
import { planChoices } from "@/lib/billing/checkout";
import { quoteFor } from "@/lib/billing/quote";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan, publicPlans } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(async () => {
  jar.clear();
  await plansMigration.up({ dryRun: false, log: () => {} });
});

const DAY = 86_400_000;
const REASON = "Prices change for the new season";
const req = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({
    role,
    name: "Sade Admin",
    email: `${role}-${new Types.ObjectId()}@fowlex.com`,
  });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A business on `plan`, `status`, `interval`, `farms`. */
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
  });
  return a;
}

describe("the plans catalog (the plans redo)", () => {
  it("counts each plan's subscribers by version and the revenue it brings, as the subscriptions list does", async () => {
    await business("Harbour Birds", { plan: "growth", farms: 3 });
    await business("Sunrise Poultry", { plan: "growth", interval: "yearly" });
    await business("Green Acres", { plan: "growth", status: "trialing" });
    await business("Ikeja Layers", { plan: "starter" });
    const dealt = await business("Old Friends", { plan: "pro" });
    await DealModel.create({
      businessId: dealt.businessId,
      kind: "percent",
      value: 50,
      startsAt: new Date(0),
      reason: "Early customer",
    });
    await signInAs("super_admin");

    const res = await catalog();
    const { plans, totals, vat } = await res.json();
    const growth = plans.find((p: { key: string }) => p.key === "growth");
    expect(growth).toMatchObject({ subscribers: 3, trialing: 1, paying: 2, byVersion: [{ version: 1, subscribers: 3 }] });
    // Each one priced as quoteFor prices it: the trial brings nothing yet.
    const expected = async (businessName: string) => {
      const sub = (await SubscriptionModel.findOne({
        businessId: (await BusinessModel.findOne({ name: businessName }).setOptions(ALL_BUSINESSES).lean())!._id,
      }).lean())!;
      const q = await quoteFor(sub.businessId, {
        planId: sub.planId,
        interval: sub.interval as "monthly",
        farms: sub.farmsPaidFor ?? 1,
      });
      return sub.interval === "yearly" ? Math.round(q.price.afterDeal / 12) : q.price.afterDeal;
    };
    expect(growth.mrrKobo).toBe((await expected("Harbour Birds")) + (await expected("Sunrise Poultry")));
    expect(plans.find((p: { key: string }) => p.key === "pro").mrrKobo).toBe(await expected("Old Friends"));
    // The totals agree with the subscriptions list's monthly revenue.
    const list = await (await subscriptions(new Request("https://admin.fowlex.com/api/subscriptions"))).json();
    expect(totals).toMatchObject({ subscribers: 5, paying: 4, mrrKobo: list.mrrKobo });
    expect(vat).toEqual({ vatOn: true, vatRate: 7.5 });
  });

  it("shows one plan: its versions, who's on each and what they pay, and everything done to it", async () => {
    const harbour = await business("Harbour Birds", { plan: "starter", farms: 1 });
    await signInAs("super_admin");
    const starter = (await currentPlan("starter"))!;
    // A price rise, while Harbour is on it: a new version; Harbour moves at renewal.
    const res = await edit(
      req("PATCH", {
        plan: { ...starter, monthlyKobo: starter.monthlyKobo + 500_000 },
        reason: REASON,
        move: "renewal",
      }),
      ctx({ key: "starter" }),
    );
    expect(res.status).toBe(200);
    await business("Sunrise Poultry", { plan: "starter" });

    const detail = await (await one(req("GET"), ctx({ key: "starter" }))).json();
    expect(detail.plan).toMatchObject({ version: 2, subscribers: 2, movingAtRenewal: 1 });
    expect(detail.versions.map((v: { version: number; subscribers: number }) => [v.version, v.subscribers])).toEqual([
      [2, 1],
      [1, 1],
    ]);
    const row = detail.subscribers.find((s: { businessId: string }) => s.businessId === harbour.businessId);
    expect(row).toMatchObject({
      business: "Harbour Birds",
      version: 1,
      movingTo: 2,
      interval: "monthly",
      hasDeal: false,
    });
    const q = await quoteFor(harbour.businessId, { planId: starter.id, interval: "monthly", farms: 1 });
    expect(row.totalKobo).toBe(q.price.total);
    expect(detail.history[0]).toMatchObject({ title: "Prices changed", reason: REASON, actor: "Sade Admin (Fowlex)" });
    expect((await one(req("GET"), ctx({ key: "gold" }))).status).toBe(404);
  });

  it("prices a change for each business before it's saved: now, and on the new terms", async () => {
    const harbour = await business("Harbour Birds", { plan: "growth", farms: 3 });
    const yearly = await business("Sunrise Poultry", { plan: "growth", interval: "yearly" });
    await DealModel.create({
      businessId: yearly.businessId,
      kind: "percent",
      value: 20,
      startsAt: new Date(0),
      reason: "Early customer",
    });
    await signInAs("super_admin");
    const growth = (await currentPlan("growth"))!;
    const next = { ...growth, monthlyKobo: 7_000_000, yearlyKobo: 70_000_000 };
    const res = await preview(req("POST", { plan: next }), ctx({ key: "growth" }));
    const p = await res.json();
    expect(p.newVersion).toBe(true);
    const h = p.businesses.find((b: { id: string }) => b.id === harbour.businessId);
    const before = await quoteFor(harbour.businessId, { planId: growth.id, interval: "monthly", farms: 3 });
    expect(h).toMatchObject({ name: "Harbour Birds", farms: 3, nowKobo: before.price.total });
    // ₦70,000 a month, the farms beyond those included at ₦20,000 each, VAT 7.5%.
    const extra = 3 - growth.farmsIncluded!;
    expect(h.afterKobo).toBe(Math.round((7_000_000 + extra * growth.extraFarmKobo!) * 1.075));
    const s = p.businesses.find((b: { id: string }) => b.id === yearly.businessId);
    expect(s).toMatchObject({
      interval: "yearly",
      hasDeal: true,
      afterMonthlyKobo: Math.round((70_000_000 * 0.8) / 12),
    });
    expect(p.monthlyChangeKobo).toBe(
      p.businesses.reduce(
        (n: number, b: { afterMonthlyKobo: number; nowMonthlyKobo: number }) =>
          n + b.afterMonthlyKobo - b.nowMonthlyKobo,
        0,
      ),
    );
    // Only the description: no new version, nothing to price differently.
    const words = await (
      await preview(req("POST", { plan: { ...growth, description: "New words" } }), ctx({ key: "growth" }))
    ).json();
    expect(words).toMatchObject({ newVersion: false, changesTerms: false });
    expect((await preview(req("POST", { plan: next }), ctx({ key: "gold" }))).status).toBe(404);
  });

  it("archives a plan: offered to nobody new, its businesses stay, nobody moves onto it; and restores it", async () => {
    const harbour = await business("Harbour Birds", { plan: "growth" });
    await signInAs("super_admin");
    const growth = (await currentPlan("growth"))!;
    await BusinessModel.updateOne({ _id: (await business("Ikeja Layers")).businessId }, { pendingPlanId: growth.id });

    expect((await archive(req("POST", { archived: true, reason: "short" }), ctx({ key: "growth" }))).status).toBe(400);
    expect((await archive(req("POST", { reason: REASON }), ctx({ key: "growth" }))).status).toBe(400);
    expect((await archive(req("POST", { archived: true, reason: REASON }), ctx({ key: "gold" }))).status).toBe(404);
    const refused = await archive(req("POST", { archived: true, reason: REASON }), ctx({ key: "starter" }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toMatch(/default/);

    expect((await archive(req("POST", { archived: true, reason: REASON }), ctx({ key: "growth" }))).status).toBe(204);
    // Again: nothing more.
    await archive(req("POST", { archived: true, reason: REASON }), ctx({ key: "growth" }));
    expect(await AdminAuditModel.countDocuments({ action: "plans.edit", kind: "archive" })).toBe(1);
    const saved = (await PlanModel.findOne({ key: "growth", current: true }).lean())!;
    expect(saved.archivedAt).toBeInstanceOf(Date);
    expect(saved.public).toBe(false);
    expect((await publicPlans()).map((p) => p.key)).not.toContain("growth");
    expect(await BusinessModel.countDocuments({ pendingPlanId: growth.id }).setOptions(ALL_BUSINESSES)).toBe(0);
    // Harbour keeps it; a business elsewhere can't choose it.
    expect((await planChoices(harbour.businessId)).map((c) => c.key)).toContain("growth");
    const other = await business("Sunrise Poultry");
    expect((await planChoices(other.businessId)).map((c) => c.key)).not.toContain("growth");
    // Nor can staff move a subscription onto it.
    const moved = await manage(
      req("POST", { action: "plan", plan: "growth", interval: "monthly", farms: 1, reason: REASON }),
      ctx({ id: other.businessId }),
    );
    expect(moved.status).toBe(400);
    expect((await moved.json()).error.message).toMatch(/archived/);
    // The catalog lists it last.
    expect((await (await catalog()).json()).plans.at(-1)).toMatchObject({
      key: "growth",
      archivedAt: expect.any(String),
    });

    expect((await archive(req("POST", { archived: false, reason: REASON }), ctx({ key: "growth" }))).status).toBe(204);
    expect((await PlanModel.findOne({ key: "growth", current: true }).lean())!.archivedAt).toBeNull();
    const detail = await (await one(req("GET"), ctx({ key: "growth" }))).json();
    expect(detail.history.slice(0, 2).map((h: { title: string }) => h.title)).toEqual([
      "Restored from the archive",
      "Archived",
    ]);
  });

  it("is open to plans.edit and subscription.change, and archived only with plans.edit", async () => {
    await signInAs("billing");
    expect((await catalog()).status).toBe(200);
    expect((await one(req("GET"), ctx({ key: "starter" }))).status).toBe(200);
    expect((await archive(req("POST", { archived: true, reason: REASON }), ctx({ key: "growth" }))).status).toBe(403);
    expect((await preview(req("POST", { plan: {} }), ctx({ key: "growth" }))).status).toBe(403);
    await signInAs("support");
    expect((await catalog()).status).toBe(403);
    expect((await one(req("GET"), ctx({ key: "starter" }))).status).toBe(403);
  });

  it("prices every subscription in one pass, skipping one whose plan is gone", async () => {
    await business("Harbour Birds", { plan: "growth" });
    const gone = await business("Ghost Farm");
    await SubscriptionModel.updateOne({ businessId: gone.businessId }, { planId: new Types.ObjectId() });
    await SubscriptionModel.updateOne(
      { businessId: (await business("Paused Farm")).businessId },
      { pausedAt: new Date() },
    );
    const book = await subscriptionBook();
    expect(book.map((e) => e.business).sort()).toEqual(["Harbour Birds", "Paused Farm"]);
    expect(book.find((e) => e.business === "Paused Farm")!.monthlyKobo).toBe(0);
  });
});
