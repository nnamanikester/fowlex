import { Types } from "mongoose";

import { asPlatform } from "@/lib/tenancy/context";
import { AuditLogModel } from "@/models/audit-log";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";

/**
 * A business's health for the console's Businesses list (Business.health, src/lib/admin/businesses.ts):
 * its latest subscription charge, and whether its people's use is falling.
 */

/** The window "use falling" compares, in days. */
export const USE_WINDOW_DAYS = 14;
const DAY = 86_400_000;
/** Businesses whose health is worked out at once. */
export const HEALTH_BATCH = 500;
const ids = (list: unknown[]) => list.map((id) => new Types.ObjectId(String(id)));

/** Each business's latest subscription charge that settled. */
export async function lastChargesOf(businessIds: Types.ObjectId[]) {
  const rows = await BillingPaymentModel.aggregate<{ _id: Types.ObjectId; status: string }>([
    {
      $match: {
        businessId: { $in: businessIds },
        kind: "subscription",
        status: { $in: ["success", "failed", "refunded"] },
      },
    },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$businessId", status: { $first: "$status" } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.status === "failed" ? ("failed" as const) : ("paid" as const)]));
}

/** What each business's people did in the last two windows (and, with `last`, when they last did). */
export async function activityOf(businessIds: Types.ObjectId[], now: Date, { last = false } = {}) {
  const recentFrom = new Date(now.getTime() - USE_WINDOW_DAYS * DAY);
  const beforeFrom = new Date(now.getTime() - 2 * USE_WINDOW_DAYS * DAY);
  const rows = await AuditLogModel.aggregate<{ _id: Types.ObjectId; last: Date; recent: number; before: number }>([
    {
      $match: {
        businessId: { $in: businessIds },
        actorId: { $ne: null },
        ...(!last && { createdAt: { $gte: beforeFrom } }),
      },
    },
    {
      $group: {
        _id: "$businessId",
        last: { $max: "$createdAt" },
        recent: { $sum: { $cond: [{ $gte: ["$createdAt", recentFrom] }, 1, 0] } },
        before: {
          $sum: {
            $cond: [{ $and: [{ $gte: ["$createdAt", beforeFrom] }, { $lt: ["$createdAt", recentFrom] }] }, 1, 0],
          },
        },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

export const falling = (use: { recent: number; before: number } | undefined) =>
  !!use && use.before > 0 && use.recent * 2 < use.before;

/**
 * Works out the health (Business.health) of `businessIds`, or of every business, a batch at a
 * time: its last charge and whether its use is falling. Safe to run any time, as often as wanted.
 * Returns how many it worked out. Free of the app's server-only modules: the deploy's migration
 * (2027-01-01-business-health) runs it too, on the connection it opened.
 */
export async function workOutHealth(businessIds?: unknown[], now: Date = new Date()) {
  return asPlatform(async () => {
    let done = 0;
    const write = async (batch: Types.ObjectId[]) => {
      const [charges, use] = await Promise.all([lastChargesOf(batch), activityOf(batch, now)]);
      await BusinessModel.collection.bulkWrite(
        batch.map((_id) => ({
          updateOne: {
            filter: { _id },
            update: {
              $set: {
                health: {
                  lastCharge: charges.get(String(_id)) ?? null,
                  useFalling: falling(use.get(String(_id))),
                  at: now,
                },
              },
            },
          },
        })),
        { ordered: false },
      );
      done += batch.length;
    };
    if (businessIds) {
      for (let i = 0; i < businessIds.length; i += HEALTH_BATCH)
        await write(ids(businessIds.slice(i, i + HEALTH_BATCH)));
      return done;
    }
    let after: Types.ObjectId | null = null;
    for (;;) {
      const batch: Types.ObjectId[] = (
        await BusinessModel.find(after ? { _id: { $gt: after } } : {}, { _id: 1 })
          .sort({ _id: 1 })
          .limit(HEALTH_BATCH)
          .lean()
      ).map((b) => b._id as Types.ObjectId);
      if (!batch.length) return done;
      await write(batch);
      after = batch[batch.length - 1];
    }
  });
}
