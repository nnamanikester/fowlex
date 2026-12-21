import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { dealDesk, dealHistory, dealTerms, moveDealDates } from "./deal-desk";
import { createDeal, endDeal } from "./deals";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import { createBusiness } from "@/lib/businesses/service";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { subscriptionsMigration } from "@/lib/migrations/2026-12-22-subscriptions";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { DealModel } from "@/models/deal";
import { setupTestDb } from "@/test/db";

setupTestDb();

const DAY = 86_400_000;
const ADMIN: AdminUser = {
  id: String(new Types.ObjectId()),
  name: "Tola",
  email: "tola@fowlex.com",
  role: "super_admin",
};
const asAdmin = <T>(fn: () => Promise<T>) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(ADMIN);
      return fn();
    }),
  );
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const day = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/** Four businesses on Pro since before billing (each with a 100% deal), then their own deals. */
async function deals() {
  const names = ["Green Acres", "Harbour Birds", "Kano Hatchery", "Owerri Broilers"];
  const ids: string[] = [];
  for (const name of names) ids.push(String((await createBusiness({ name }))._id));
  await plansMigration.up({ dryRun: false, log: () => {} });
  await subscriptionsMigration.up({ dryRun: false, log: () => {} });
  const [green, harbour, kano, owerri] = ids;
  await asAdmin(async () => {
    // Harbour: 20% off for the next 10 days. Kano: starts next month. Owerri: ended now.
    await createDeal(harbour, { kind: "percent", value: 20, endsAt: day(10), reason: "Expo offer, two weeks" });
    await createDeal(kano, {
      kind: "fixed",
      value: 5_000_000,
      applies: "yearly",
      startsAt: day(30),
      reason: "Co-op price agreed",
    });
    await endDeal(owerri, { reason: "They asked to pay full price" });
  });
  return { green, harbour, kano, owerri };
}

describe("the Deals desk", () => {
  it("puts each deal in its view with counts, the revenue it forgoes, and pages", async () => {
    const { green, harbour } = await deals();
    const desk = await asAdmin(() => dealDesk());
    expect(desk.counts).toEqual({ all: 6, active: 2, scheduled: 1, ending: 1, ended: 3 });
    expect(desk.total).toBe(6);
    const active = await asAdmin(() => dealDesk({ view: "active" }));
    const byName = Object.fromEntries(active.rows.map((r) => [r.business, r]));
    // Pro is ₦120,000 a month: 100% off forgoes all of it, 20% off a fifth.
    expect(byName["Green Acres"]).toMatchObject({ state: "active", forgoneMonthlyKobo: 12_000_000, plan: "Pro" });
    expect(byName["Harbour Birds"]).toMatchObject({ forgoneMonthlyKobo: 2_400_000, interval: "monthly" });
    expect(desk.strip).toMatchObject({ active: 2, forgoneMonthlyKobo: 14_400_000, endingSoon: 1 });
    expect((await asAdmin(() => dealDesk({ view: "ending" }))).rows.map((r) => r.business)).toEqual(["Harbour Birds"]);
    const scheduled = (await asAdmin(() => dealDesk({ view: "scheduled" }))).rows[0];
    // Kano's deal is for yearly payments and Kano pays monthly: nothing forgone yet.
    expect(scheduled).toMatchObject({ business: "Kano Hatchery", state: "scheduled", forgoneMonthlyKobo: 0 });
    const ended = (await asAdmin(() => dealDesk({ view: "ended" }))).rows;
    expect(ended.every((r) => r.forgoneMonthlyKobo === 0 && r.stoppedAt)).toBe(true);

    // Filters and search; an unknown view is everything; sizes are kept sane.
    expect((await asAdmin(() => dealDesk({ kind: "fixed" }))).rows.map((r) => r.business)).toEqual(["Kano Hatchery"]);
    expect((await asAdmin(() => dealDesk({ applies: "yearly" }))).total).toBe(1);
    expect((await asAdmin(() => dealDesk({ q: "harb" }))).total).toBe(2);
    expect((await asAdmin(() => dealDesk({ q: "expo" }))).total).toBe(1);
    expect(await asAdmin(() => dealDesk({ view: "nope", page: 2, size: 1 }))).toMatchObject({
      page: 2,
      size: 5,
      total: 6,
      rows: expect.any(Array),
    });
    expect((await asAdmin(() => dealDesk({ page: 2, size: 5 }))).rows).toHaveLength(1);

    // What payments were discounted: in all, per deal, and by Lagos month over the year.
    const greenDeal = (await DealModel.findOne({ businessId: green, endedAt: null })
      .setOptions({ allBusinesses: true })
      .lean())!;
    const harbourDeal = (await DealModel.findOne({ businessId: harbour, endedAt: null })
      .setOptions({ allBusinesses: true })
      .lean())!;
    const paid = (at: Date, dealId: Types.ObjectId, discountKobo: number, status = "success") => ({
      businessId: dealId,
      reference: `ref_${new Types.ObjectId()}`,
      status,
      amountKobo: 1_000,
      discountKobo,
      dealId,
      paidAt: at,
      createdAt: at,
    });
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
    await BillingPaymentModel.collection.insertMany([
      paid(now, greenDeal._id, 12_000_000),
      paid(lastMonth, greenDeal._id, 12_000_000),
      paid(now, harbourDeal._id, 2_400_000, "refunded"),
      paid(now, harbourDeal._id, 9_999, "failed"),
      paid(new Date(now.getTime() - 400 * DAY), greenDeal._id, 1_000),
    ]);
    const after = await asAdmin(() => dealDesk());
    expect(after.strip.forgoneTotalKobo).toBe(26_401_000);
    expect(after.rows.find((r) => r.id === String(harbourDeal._id))!.forgoneTotalKobo).toBe(2_400_000);
    expect(after.strip.byMonth).toHaveLength(12);
    expect(after.strip.byMonth.at(-1)).toMatchObject({ kobo: 14_400_000 });
    expect(after.strip.byMonth.at(-2)).toMatchObject({ kobo: 12_000_000 });
    expect(after.strip.byMonth.at(0)!.kobo).toBe(0);
    // The table's totals row covers every deal in the view, not just the page: on a page past
    // the last, with no rows shown, it's the same.
    expect(after.sums.forgoneTotalKobo).toBe(26_401_000);
    const past = await asAdmin(() => dealDesk({ size: 5, page: 9 }));
    expect(past.rows).toEqual([]);
    expect(past.sums).toEqual(after.sums);
    expect(past.sums.forgoneMonthlyKobo).toBe(after.strip.forgoneMonthlyKobo);
  });

  it("gives a business's terms to price a new deal against", async () => {
    const { green } = await deals();
    const terms = await asAdmin(() => dealTerms(green));
    expect(terms).toMatchObject({
      business: { id: green, name: "Green Acres" },
      plan: { name: "Pro", monthlyKobo: 12_000_000 },
      interval: "monthly",
      farms: 1,
      status: "active",
      current: { kind: "percent", value: 100, applies: "both" },
      vat: { vatOn: expect.any(Boolean) },
    });
    expect(await refusal(asAdmin(() => dealTerms("nope")))).toMatchObject({ status: 404 });
    // A business with no subscription: its plan (none here), monthly, one farm.
    const bare = String((await createBusiness({ name: "New Farm" }))._id);
    expect(await asAdmin(() => dealTerms(bare))).toMatchObject({
      interval: "monthly",
      farms: 1,
      status: null,
      current: null,
    });
  });

  it("moves a deal's dates with a reason, audited, and tells its story", async () => {
    const { harbour, kano, owerri } = await deals();
    const harbourDeal = (await asAdmin(() => dealDesk({ q: "Harbour", view: "active" }))).rows[0];
    const kanoDeal = (await asAdmin(() => dealDesk({ view: "scheduled" }))).rows[0];
    const owerriEnded = (await asAdmin(() => dealDesk({ q: "Owerri" }))).rows[0];

    expect(await refusal(asAdmin(() => moveDealDates(harbourDeal.id, { endsAt: day(60), reason: "x" })))).toMatchObject(
      {
        code: "reason_required",
      },
    );
    expect(await refusal(asAdmin(() => moveDealDates("nope", { reason: "A good long reason" })))).toMatchObject({
      status: 404,
    });
    expect(
      await refusal(asAdmin(() => moveDealDates(owerriEnded.id, { endsAt: day(60), reason: "A good long reason" }))),
    ).toMatchObject({ code: "ended" });
    expect(
      await refusal(asAdmin(() => moveDealDates(harbourDeal.id, { startsAt: day(5), reason: "A good long reason" }))),
    ).toMatchObject({ code: "started", field: "startsAt" });
    expect(
      await refusal(asAdmin(() => moveDealDates(harbourDeal.id, { endsAt: "soon", reason: "A good long reason" }))),
    ).toMatchObject({ code: "invalid", field: "endsAt" });
    expect(
      await refusal(asAdmin(() => moveDealDates(harbourDeal.id, { endsAt: day(-1), reason: "A good long reason" }))),
    ).toMatchObject({ field: "endsAt" });
    expect(
      await refusal(asAdmin(() => moveDealDates(kanoDeal.id, { startsAt: day(-1), reason: "A good long reason" }))),
    ).toMatchObject({ field: "startsAt" });

    const longer = await asAdmin(() =>
      moveDealDates(harbourDeal.id, { endsAt: day(60), reason: "Extended for the dry season" }),
    );
    expect(new Date(longer.endsAt!).getTime()).toBeGreaterThan(Date.now() + 59 * DAY);
    const open = await asAdmin(() =>
      moveDealDates(harbourDeal.id, { endsAt: null, reason: "Until we review it in March" }),
    );
    expect(open.endsAt).toBeNull();
    const kept = await asAdmin(() => moveDealDates(harbourDeal.id, { reason: "Nothing changes, just noted" }));
    expect(kept.endsAt).toBeNull();
    const sooner = await asAdmin(() =>
      moveDealDates(kanoDeal.id, { startsAt: day(7), endsAt: "", reason: "They pay early" }),
    );
    expect(new Date(sooner.startsAt).getTime()).toBeLessThan(Date.now() + 8 * DAY);
    const [audit] = await AdminAuditModel.find({ action: "deal.create", kind: "dates" }).sort({ at: 1 }).lean();
    expect(audit).toMatchObject({ reason: "Extended for the dry season", target: { type: "deal" } });

    const story = await asAdmin(() => dealHistory(harbourDeal.id));
    expect(story.deal.id).toBe(harbourDeal.id);
    expect(story.hasSubscription).toBe(true);
    expect(story).toMatchObject({ business: { id: harbour, name: "Harbour Birds" }, state: "active" });
    expect(story.events.map((e) => e.title)).toEqual([
      "Dates moved",
      "Dates moved",
      "Dates moved",
      "Agreed, replacing the deal before",
    ]);
    expect(story.events[0]).toMatchObject({ actor: "Tola (Fowlex)", reason: "Nothing changes, just noted" });
    expect(story.payments).toEqual([]);
    expect(await refusal(asAdmin(() => dealHistory("nope")))).toMatchObject({ status: 404 });
    // The launch deal it replaced tells its side; an ended one says so; a fresh one was agreed.
    const launch = (await asAdmin(() => dealDesk({ q: "Harbour", view: "ended" }))).rows[0];
    expect((await asAdmin(() => dealHistory(launch.id))).events.map((e) => e.title)).toContain(
      "Replaced by a new deal",
    );
    expect((await asAdmin(() => dealHistory(owerriEnded.id))).events.map((e) => e.title)).toContain("Ended early");
    const fresh = String((await createBusiness({ name: "Fresh Farm" }))._id);
    const agreed = await asAdmin(() =>
      createDeal(fresh, { kind: "percent", value: 10, reason: "First customer offer" }),
    );
    expect((await asAdmin(() => dealHistory(agreed.id))).events.map((e) => e.title)).toEqual(["Agreed"]);
    void kano;
    void owerri;
  });
});
