import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

type Payment = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  planId: Types.ObjectId | null;
  interval: string;
  farms: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  createdAt?: Date;
};

/**
 * Before the fix, a business on a 100% deal could press Confirm on the billing page with nothing
 * changed, and each press recorded another ₦0 "deal" checkout payment, starting its period again.
 * This keeps the earliest of each run of them (per business, plan, interval and farms) and removes
 * the rest (soft-deleted: hidden, kept on record). A subscription whose current period came from a
 * removed one is put back on the kept one's period, so nothing depends on what's removed.
 *
 * Collections are named here as they are today. Safe to run again: removed ones are skipped.
 */
export const duplicateDealPaymentsMigration: Migration = {
  id: "2026-12-23-duplicate-deal-payments",
  description: "Remove repeated ₦0 deal checkout payments recorded by pressing Confirm with nothing changed",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const payments = db.collection("billingpayments");
    const subscriptions = db.collection("subscriptions");
    const found = await payments
      .find<Payment>(
        {
          method: "checkout",
          kind: "subscription",
          status: "success",
          amountKobo: 0,
          channel: "deal",
          deletedAt: null,
        },
        { projection: { businessId: 1, planId: 1, interval: 1, farms: 1, periodStart: 1, periodEnd: 1, createdAt: 1 } },
      )
      .sort({ createdAt: 1, _id: 1 })
      .toArray();
    const groups = new Map<string, Payment[]>();
    for (const p of found) {
      const key = [p.businessId, p.planId, p.interval, p.farms].map(String).join("|");
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    let removed = 0;
    let repointed = 0;
    const now = new Date();
    for (const [kept, ...extra] of groups.values()) {
      if (!extra.length) continue;
      removed += extra.length;
      const starts = extra.map((p) => p.periodStart).filter((d): d is Date => !!d);
      const sub = await subscriptions.findOne<{ _id: Types.ObjectId; currentPeriodStart: Date | null }>({
        businessId: kept.businessId,
        currentPeriodStart: { $in: starts },
      });
      if (sub && kept.periodStart && kept.periodEnd) {
        repointed++;
        if (!dryRun)
          await subscriptions.updateOne(
            { _id: sub._id },
            {
              $set: {
                currentPeriodStart: kept.periodStart,
                currentPeriodEnd: kept.periodEnd,
                nextChargeAt: kept.periodEnd,
              },
            },
          );
      }
      if (!dryRun) await payments.updateMany({ _id: { $in: extra.map((p) => p._id) } }, { $set: { deletedAt: now } });
    }
    log(
      `${dryRun ? "Would remove" : "Removed"} ${removed} repeated ₦0 deal payments; ${repointed} subscriptions put back on the first one's period`,
    );
    return { removed, repointed };
  },
};
