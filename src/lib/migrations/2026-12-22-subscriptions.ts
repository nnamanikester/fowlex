import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

/** Why every business on Fowlex before billing started pays nothing until Fowlex says otherwise. */
export const BEFORE_BILLING = "On Fowlex before billing started";

/** A month on from `start`, the same day or the month's last (as src/lib/billing/status.ts). */
function monthOn(start: Date) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
  return end;
}

/**
 * Billing starts: every business already on Fowlex gets a subscription, active on the plan it's on
 * (Pro, from the plans migration), monthly, its period starting now, paying for its farms; and a
 * 100% deal until changed, so nobody is ever charged by surprise. Staff change the deal later, one
 * business at a time. A business that has a subscription, or a deal, keeps it: safe to run again.
 *
 * Collections are named here as they are today, so a later rename can't change what this did.
 */
export const subscriptionsMigration: Migration = {
  id: "2026-12-22-subscriptions",
  description: "Give every existing business an active subscription on its plan, and a 100% deal until changed",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const businesses = db.collection("businesses");
    const subscriptions = db.collection("subscriptions");
    const deals = db.collection("deals");
    const farms = db.collection("farms");
    const now = new Date();
    const end = monthOn(now);

    const all = await businesses
      .find<{ _id: Types.ObjectId; planId?: Types.ObjectId | null }>({ deletedAt: null }, { projection: { planId: 1 } })
      .toArray();
    const subscribed = new Set(
      (await subscriptions.find({}, { projection: { businessId: 1 } }).toArray()).map((s) => String(s.businessId)),
    );
    const withDeal = new Set(
      (await deals.find({}, { projection: { businessId: 1 } }).toArray()).map((d) => String(d.businessId)),
    );
    let made = 0;
    let dealt = 0;
    let skipped = 0;
    for (const business of all) {
      const id = String(business._id);
      if (!subscribed.has(id)) {
        // No plan means no plans exist yet: nothing to bill, and nothing is limited.
        if (!business.planId) {
          skipped++;
          continue;
        }
        const farmCount = await farms.countDocuments({ businessId: business._id, status: "active", deletedAt: null });
        if (!dryRun)
          await subscriptions.insertOne({
            businessId: business._id,
            planId: business.planId,
            interval: "monthly",
            farmsPaidFor: Math.max(1, farmCount),
            status: "active",
            statusChangedAt: now,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            currentPeriodStart: now,
            currentPeriodEnd: end,
            trialEndsAt: null,
            nextChargeAt: end,
            authorizationCode: null,
            card: { last4: null, brand: null, expMonth: null, expYear: null, bank: null, email: null },
            createdBy: null,
            deletedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        made++;
      }
      if (!withDeal.has(id) && business.planId) {
        if (!dryRun)
          await deals.insertOne({
            businessId: business._id,
            kind: "percent",
            value: 100,
            applies: "both",
            startsAt: now,
            endsAt: null,
            reason: BEFORE_BILLING,
            by: null,
            byName: "Fowlex",
            endedAt: null,
            endNoticeSentAt: null,
            createdBy: null,
            deletedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        dealt++;
      }
    }
    log(`${dryRun ? "Would give" : "Gave"} ${made} businesses a subscription, and ${dealt} a 100% deal`);
    if (skipped) log(`${skipped} businesses have no plan (no plans exist yet): no subscription`);
    return { subscriptions: made, deals: dealt, noPlan: skipped };
  },
};
