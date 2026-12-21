import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as bulk } from "./subscriptions/bulk/route";
import { GET as exportDesk } from "./subscriptions/desk/export/route";
import { GET as desk } from "./subscriptions/desk/route";
import { GET as forecast } from "./subscriptions/forecast/route";
import { GET as panel } from "./subscriptions/[businessId]/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { listSubscriptions } from "@/lib/billing/admin";
import { CSV_BATCH } from "@/lib/csv-stream";
import { quoteFor } from "@/lib/billing/quote";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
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
const REASON = "Agreed on a call with the owner";
const get = (route: (r: Request) => Promise<Response>, query = "") =>
  route(new Request(`https://admin.fowlex.com/api/subscriptions/x${query}`)).then((r) => r.json());
const post = (body: unknown) =>
  new Request("https://admin.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });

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

type Opts = {
  plan?: string;
  status?: string;
  interval?: string;
  farms?: number;
  inDays?: number;
  card?: boolean;
  paused?: boolean;
  cancelling?: boolean;
};
async function business(name: string, o: Opts = {}) {
  const { plan = "starter", status = "active", interval = "monthly", farms = 1, inDays = 10, card = true } = o;
  const a = actor({ email: `${new Types.ObjectId()}@f.com` });
  await seatActors();
  const p = (await currentPlan(plan))!;
  await BusinessModel.updateOne({ _id: a.businessId }, { name, planId: p.id }).setOptions(ALL_BUSINESSES);
  const end = new Date(Date.now() + inDays * DAY);
  await SubscriptionModel.create({
    businessId: a.businessId,
    planId: p.id,
    status: status as "active",
    interval: interval as "monthly",
    farmsPaidFor: farms,
    currentPeriodStart: new Date(end.getTime() - 30 * DAY),
    currentPeriodEnd: end,
    trialEndsAt: status === "trialing" ? end : null,
    nextChargeAt: ["active", "trialing"].includes(status) && !o.paused && !o.cancelling ? end : null,
    pausedAt: o.paused ? new Date() : null,
    cancelAtPeriodEnd: !!o.cancelling,
    ...(card && { authorizationCode: "AUTH_abc", card: { last4: "4081", brand: "visa" } }),
  });
  return a.businessId;
}

describe("the subscriptions desk (the subscriptions redo)", () => {
  it("counts every view, filters in any combination, and its strip follows the filters", async () => {
    const harbour = await business("Harbour Birds", { plan: "growth", farms: 3 });
    await business("Sunrise Poultry", { plan: "pro", interval: "yearly", inDays: 40 });
    await business("Green Acres", { status: "trialing", inDays: 3, card: false });
    await business("Ikeja Layers", { status: "trialing", inDays: 12 });
    await business("Owerri Broilers", { status: "past_due" });
    await business("Kano Hatchery", { status: "grace" });
    await business("Jos Highland", { status: "read_only" });
    await business("Lekki Farms", { paused: true });
    await business("Abuja Agro", { cancelling: true });
    await business("Enugu Coop", { status: "cancelled" });
    const dealt = await business("Old Friends", { plan: "growth" });
    await DealModel.create({
      businessId: dealt,
      kind: "percent",
      value: 50,
      startsAt: new Date(0),
      endsAt: new Date(Date.now() + 5 * DAY),
      reason: "Early customer",
    });
    await signInAs("billing");

    const all = await get(desk);
    expect(all.counts).toEqual({
      all: 11,
      active: 4,
      trialing: 2,
      trial_ending: 1,
      past_due: 2,
      grace: 1,
      read_only: 1,
      paused: 1,
      cancelling: 1,
      cancelled: 1,
      deal_ending: 1,
    });
    // The strip agrees with the subscriptions list's monthly revenue.
    expect(all.strip.mrrKobo).toBe((await listSubscriptions()).mrrKobo);
    const h = all.rows.find((r: { businessId: string }) => r.businessId === harbour);
    const q = await quoteFor(harbour, { planId: (await currentPlan("growth"))!.id, interval: "monthly", farms: 3 });
    expect(h).toMatchObject({
      plan: { key: "growth", version: 1 },
      farms: 3,
      totalKobo: q.price.total,
      monthlyKobo: q.price.afterDeal,
      hasCard: true,
    });

    const view = async (query: string) => (await get(desk, query)).rows.map((r: { business: string }) => r.business);
    expect(await view("?view=trial_ending")).toEqual(["Green Acres"]);
    expect(await view("?view=past_due")).toEqual(["Kano Hatchery", "Owerri Broilers"]);
    expect(await view("?view=deal_ending")).toEqual(["Old Friends"]);
    expect(await view("?plan=growth&deal=no")).toEqual(["Harbour Birds"]);
    expect(await view("?interval=yearly")).toEqual(["Sunrise Poultry"]);
    expect(await view("?card=no")).toEqual(["Green Acres"]);
    expect(await view("?status=grace&version=1")).toEqual(["Kano Hatchery"]);
    expect(await view("?q=harb")).toEqual(["Harbour Birds"]);
    // Next charge in the next 2 to 15 days; monthly revenue from ₦50,000.
    const from = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 15 * DAY).toISOString().slice(0, 10);
    expect(await view(`?view=active&from=${from}&to=${to}&min=50000`)).toEqual(["Harbour Birds"]);
    expect(await view(`?max=0&view=active`)).toEqual([]);
    const filtered = await get(desk, "?plan=growth");
    expect(filtered.counts.all).toBe(2);
    expect(filtered.strip).toMatchObject({ subscriptions: 2, paying: 2 });
    expect(filtered.strip.arpuKobo).toBe(Math.round(filtered.strip.mrrKobo / 2 / 100) * 100);
    expect(all.plans.map((p: { key: string }) => p.key)).toEqual(["growth", "pro", "starter"]);
  });

  it("forecasts the next 30 days' renewals, priced as they'll be charged", async () => {
    const a = await business("Harbour Birds", { plan: "growth", inDays: 5 });
    await business("Sunrise Poultry", { inDays: 5 });
    await business("Ikeja Layers", { status: "trialing", inDays: 12 });
    await business("Green Acres", { status: "trialing", inDays: 3, card: false });
    await business("Lekki Farms", { paused: true, inDays: 5 });
    await business("Abuja Agro", { cancelling: true, inDays: 5 });
    await business("Far Away", { inDays: 45 });
    // Harbour moves to yearly at its renewal, and its deal ends before then.
    await SubscriptionModel.updateOne({ businessId: a }, { pendingInterval: "yearly" });
    await DealModel.create({
      businessId: a,
      kind: "percent",
      value: 50,
      startsAt: new Date(0),
      endsAt: new Date(Date.now() + 2 * DAY),
      reason: "Short deal",
    });
    await signInAs("billing");
    const f = await get(forecast);
    expect(f.count).toBe(3);
    expect(f.days.map((d: { count: number }) => d.count)).toEqual([2, 1]);
    const growth = (await currentPlan("growth"))!;
    const harbour = f.days[0].items.find((i: { business: string }) => i.business === "Harbour Birds");
    expect(harbour.amountKobo).toBe(Math.round(growth.yearlyKobo * 1.075));
    expect(f.totalKobo).toBe(f.days.reduce((n: number, d: { totalKobo: number }) => n + d.totalKobo, 0));
    expect(f.noCard).toBe(0);
    // At least a week, at most 90 days; nonsense is 30.
    expect((await get(forecast, "?days=3")).count).toBe(2);
    expect((await get(forecast, "?days=soon")).count).toBe(3);
  });

  it("extends many trials and moves many next charges at once, each audited, saying which it couldn't", async () => {
    const t1 = await business("Ikeja Layers", { status: "trialing", inDays: 3 });
    const t2 = await business("Green Acres", { status: "trialing", inDays: 5 });
    const active = await business("Harbour Birds");
    await signInAs("billing");
    const before = (await SubscriptionModel.findOne({ businessId: t1 }).lean())!.trialEndsAt!;
    const res = await (
      await bulk(post({ action: "extend_trial", days: 7, businessIds: [t1, t2, active, t1], reason: REASON }))
    ).json();
    expect(res.changed).toBe(2);
    expect(res.skipped).toEqual([{ businessId: active, business: "Harbour Birds", why: "Not on a trial." }]);
    const after = (await SubscriptionModel.findOne({ businessId: t1 }).lean())!.trialEndsAt!;
    expect(after.getTime() - before.getTime()).toBe(7 * DAY);
    expect(await AdminAuditModel.countDocuments({ action: "subscription.change", kind: "dates", reason: REASON })).toBe(
      2,
    );

    const day = new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10);
    const moved = await (
      await bulk(post({ action: "move_charge", date: day, businessIds: [active, t1], reason: REASON }))
    ).json();
    expect(moved.changed).toBe(1);
    expect(moved.skipped[0]).toMatchObject({ business: "Ikeja Layers", why: "Only an active subscription renews." });
    expect((await SubscriptionModel.findOne({ businessId: active }).lean())!.nextChargeAt!.toISOString()).toBe(
      `${day}T05:30:00.000Z`,
    );

    for (const [body, field] of [
      [{ action: "nope", businessIds: [t1], reason: REASON }, "action"],
      [{ action: "extend_trial", days: 7, businessIds: [t1], reason: "short" }, "reason"],
      [{ action: "extend_trial", days: 7, businessIds: [], reason: REASON }, "businessIds"],
      [{ action: "extend_trial", days: 0, businessIds: [t1], reason: REASON }, "days"],
      [{ action: "move_charge", date: "soon", businessIds: [t1], reason: REASON }, "date"],
    ] as const) {
      const r = await bulk(post(body));
      expect(r.status).toBe(400);
      expect((await r.json()).error.field).toBe(field);
    }
    const unknown = await (
      await bulk(post({ action: "extend_trial", days: 7, businessIds: [String(new Types.ObjectId())], reason: REASON }))
    ).json();
    expect(unknown.skipped[0].why).toBe("No subscription.");
  });

  it("shows one subscription: its next charge priced as it'll be charged, payments, invoices and history", async () => {
    const id = await business("Harbour Birds", { plan: "growth", farms: 3 });
    const growth = (await currentPlan("growth"))!;
    await SubscriptionModel.updateOne({ businessId: id }, { pendingFarms: 4 });
    const payment = await BillingPaymentModel.create({
      businessId: id,
      reference: "bill_1",
      status: "success",
      amountKobo: 6_000_000,
      kind: "subscription",
    });
    await BillingInvoiceModel.collection.insertOne({
      businessId: new Types.ObjectId(id),
      number: "FWX-2026-000001",
      totalKobo: 6_000_000,
      issuedAt: new Date(),
      paymentId: payment._id,
    });
    await AdminAuditModel.create({
      adminId: null,
      adminName: "Sade Admin",
      adminEmail: "s@fowlex.com",
      action: "subscription.change",
      kind: "pause",
      target: { businessId: id, type: "subscription" },
      reason: "Owner travelling",
      at: new Date(),
    });
    await signInAs("billing");
    const p = await panel(new Request("https://admin.fowlex.com/x"), {
      params: Promise.resolve({ businessId: id }),
    }).then((r) => r.json());
    expect(p.business).toBe("Harbour Birds");
    const q = await quoteFor(id, {
      planId: growth.id,
      interval: "monthly",
      farms: 4,
      at: new Date(p.subscription.nextChargeAt),
    });
    expect(p.upcoming).toMatchObject({ plan: "Growth v1", farms: 4, totalKobo: q.price.total });
    expect(p.payments[0]).toMatchObject({ reference: "bill_1" });
    expect(p.invoices).toEqual([expect.objectContaining({ number: "FWX-2026-000001", totalKobo: 6_000_000 })]);
    expect(p.history[0]).toMatchObject({
      title: "Renewals paused",
      reason: "Owner travelling",
      actor: "Sade Admin (Fowlex)",
    });
    // A business without a subscription: nothing upcoming.
    const bare = actor();
    await seatActors();
    const none = await panel(new Request("https://admin.fowlex.com/x"), {
      params: Promise.resolve({ businessId: bare.businessId }),
    }).then((r) => r.json());
    expect(none).toMatchObject({ subscription: null, upcoming: null, business: null });
  });

  it("answers a page by business name with the total, its strip and counts over everything shown", async () => {
    await business("Cedar Farms", { plan: "growth" });
    await business("Acacia Farms");
    await business("Baobab Farms", { status: "trialing", card: false });
    await business("Delta Farms", { paused: true });
    const dealt = await business("Ebony Farms", { plan: "growth" });
    await DealModel.create({ businessId: dealt, kind: "percent", value: 100, startsAt: new Date(0), reason: "Free" });
    const given = await business("Fig Farms", { plan: "growth" });
    await DealModel.create({ businessId: given, kind: "percent", value: 50, startsAt: new Date(0), reason: "Half" });
    await signInAs("billing");

    const all = await get(desk);
    const second = await get(desk, "?page=2&size=2");
    expect(second).toMatchObject({ total: 6, page: 2, size: 2 });
    expect(second.rows.map((r: { business: string }) => r.business)).toEqual(["Cedar Farms", "Delta Farms"]);
    // The strip is everything shown, the same on every page, and agrees with the subscriptions list.
    expect(second.strip).toEqual(all.strip);
    expect(all.strip).toMatchObject({ subscriptions: 6, paying: 3, trialing: 1 });
    expect(all.strip.mrrKobo).toBe((await listSubscriptions()).mrrKobo);
    expect(second.counts.all).toBe(6);
    // Nothing a month: not earning, paused, or a 100% deal; something a month with a deal.
    const names = async (query: string) => (await get(desk, query)).rows.map((r: { business: string }) => r.business);
    expect(await names("?max=0")).toEqual(["Baobab Farms", "Delta Farms", "Ebony Farms"]);
    expect(await names("?deal=yes&min=1")).toEqual(["Fig Farms"]);
    expect(await names("?min=100000000")).toEqual([]);
    const refused = await desk(new Request("https://admin.fowlex.com/api/subscriptions/desk?size=500"));
    expect(refused.status).toBe(400);
  });

  it("sorts the whole desk by business, status or next charge, and refuses what it can't sort by", async () => {
    await business("Cedar Farms", { inDays: 5 });
    await business("Acacia Farms", { inDays: 20 });
    await business("Baobab Farms", { status: "trialing", inDays: 10 });
    // Cancelled: no next charge. It comes last whichever way next charge is sorted.
    await business("Ziziphus Farms", { status: "cancelled" });
    await signInAs("billing");
    const names = async (query: string) => (await get(desk, query)).rows.map((r: { business: string }) => r.business);
    expect(await names("?sort=business&dir=desc&size=2")).toEqual(["Ziziphus Farms", "Cedar Farms"]);
    expect(await names("?sort=next")).toEqual(["Cedar Farms", "Baobab Farms", "Acacia Farms", "Ziziphus Farms"]);
    expect(await names("?sort=next&dir=desc")).toEqual([
      "Acacia Farms",
      "Baobab Farms",
      "Cedar Farms",
      "Ziziphus Farms",
    ]);
    // A page across the line between those with a next charge and those without, and one past it.
    expect(await names("?sort=next&page=2&size=2")).toEqual(["Acacia Farms", "Ziziphus Farms"]);
    expect(await names("?sort=next&dir=desc&page=2&size=2")).toEqual(["Cedar Farms", "Ziziphus Farms"]);
    expect(await names("?sort=next&page=3&size=2")).toEqual([]);
    expect(await names("?sort=status&dir=desc&size=1")).toEqual(["Baobab Farms"]);
    const refused = await desk(new Request("https://admin.fowlex.com/api/subscriptions/desk?sort=mrr"));
    expect(refused.status).toBe(400);
  });

  it("exports every subscription that matches as CSV, past one batch, and keeps the export in the audit log", async () => {
    const plan = (await currentPlan("starter"))!;
    const ids = Array.from({ length: CSV_BATCH + 5 }, () => new Types.ObjectId());
    await BusinessModel.collection.insertMany(
      ids.map((_id, i) => ({ _id, name: `Farm ${String(i).padStart(4, "0")}`, slug: `farm-${i}`, deletedAt: null })),
    );
    await SubscriptionModel.collection.insertMany(
      ids.map((businessId, i) => ({
        businessId,
        planId: new Types.ObjectId(plan.id),
        status: i % 5 ? "active" : "trialing",
        interval: "monthly",
        farmsPaidFor: 1,
        pausedAt: null,
        cancelAtPeriodEnd: false,
        createdAt: new Date(),
        deletedAt: null,
      })),
    );
    const exporting = (query = "") =>
      exportDesk(new Request(`https://admin.fowlex.com/api/subscriptions/desk/export${query}`));
    expect((await exporting()).status).toBe(401);
    await signInAs("support");
    expect((await exporting()).status).toBe(403);
    await signInAs("billing");
    const res = await exporting("?sort=business&dir=desc");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("fowlex-subscriptions.csv");
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines).toHaveLength(CSV_BATCH + 6);
    expect(lines[1].split(",")[0]).toBe(`"Farm ${String(CSV_BATCH + 4).padStart(4, "0")}"`);
    const trials = (await (await exporting("?view=trialing")).text()).trim().split("\r\n");
    expect(trials).toHaveLength(Math.ceil((CSV_BATCH + 5) / 5) + 1);
    const audit = await AdminAuditModel.find({ kind: "export" }).sort({ at: 1 }).lean();
    expect(audit.map((a) => [a.action, (a.after as { view?: string }).view ?? null])).toEqual([
      ["payments.read", null],
      ["payments.read", "trialing"],
    ]);
    expect((await exporting("?sort=card")).status).toBe(400);
  }, 60_000);

  it("opens the first page of 10,000 subscriptions, with its strip, in under a second", async () => {
    const plan = (await currentPlan("starter"))!;
    const at = new Date();
    const ids = Array.from({ length: 10_000 }, () => new Types.ObjectId());
    await BusinessModel.collection.insertMany(
      ids.map((_id, i) => ({
        _id,
        name: `Farm ${String(i).padStart(5, "0")}`,
        slug: `farm-${i}`,
        status: "active",
        planId: new Types.ObjectId(plan.id),
        createdAt: at,
        deletedAt: null,
      })),
    );
    await SubscriptionModel.collection.insertMany(
      ids.map((businessId, i) => ({
        businessId,
        planId: new Types.ObjectId(plan.id),
        status: i % 10 ? "active" : "trialing",
        interval: i % 3 ? "monthly" : "yearly",
        farmsPaidFor: 1 + (i % 4),
        pausedAt: null,
        cancelAtPeriodEnd: false,
        trialEndsAt: i % 10 ? null : new Date(at.getTime() + 20 * DAY),
        nextChargeAt: new Date(at.getTime() + (i % 30) * DAY),
        createdAt: at,
        deletedAt: null,
      })),
    );
    await BusinessModel.syncIndexes();
    await SubscriptionModel.syncIndexes();
    await signInAs("billing");
    const started = performance.now();
    const page = await get(desk);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, page: 1, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(page.counts).toMatchObject({ all: 10_000, trialing: 1_000, active: 9_000 });
    expect(page.strip).toMatchObject({ subscriptions: 10_000, paying: 9_000, trialing: 1_000 });
    expect(page.strip.mrrKobo).toBe((await listSubscriptions()).mrrKobo);
  }, 60_000);

  it("lets billing and payments readers look; only subscription.change changes many", async () => {
    await signInAs("treasury");
    expect((await desk(new Request("https://admin.fowlex.com/x"))).status).toBe(200);
    expect((await forecast(new Request("https://admin.fowlex.com/x"))).status).toBe(200);
    expect((await bulk(post({}))).status).toBe(403);
    await signInAs("support");
    expect((await desk(new Request("https://admin.fowlex.com/x"))).status).toBe(403);
    expect((await forecast(new Request("https://admin.fowlex.com/x"))).status).toBe(403);
    expect(
      (await panel(new Request("https://admin.fowlex.com/x"), { params: Promise.resolve({ businessId: "x" }) })).status,
    ).toBe(403);
  });
});
