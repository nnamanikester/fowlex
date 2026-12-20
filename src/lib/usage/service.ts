import "server-only";

import { Types } from "mongoose";

import { areaOf, USAGE_AREA_KEYS, USAGE_AREAS, type UsageAreaKey } from "./areas";
import { addDays, today } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { FeatureUseModel } from "@/models/feature-use";

/**
 * Privacy-friendly feature usage: one count per business, area and Lagos day, nothing else. A
 * request is counted after it succeeds (src/lib/auth/guard.ts), never slowing or failing it.
 */
export const USAGE_DAYS = 30;

/** Counts one use of `area` by a business today. One atomic `$inc`; never throws. */
export async function countUse(businessId: string, area: UsageAreaKey, now = new Date()) {
  try {
    if (!Types.ObjectId.isValid(businessId)) return;
    await connectDb();
    await FeatureUseModel.updateOne(
      { businessId: new Types.ObjectId(businessId), area, day: today(now) },
      { $inc: { count: 1 }, $setOnInsert: { at: now } },
      { upsert: true, ...ALL_BUSINESSES },
    );
  } catch (error) {
    // (Two first uses at once: MongoDB retries the losing upsert itself, so both count.)
    console.error("[usage] counting a use", error);
  }
}

/**
 * Counts a successful request to an API path for a business, if the path is a counted area. The
 * promise is the caller's to hand to waitUntil, so the answer goes back without waiting for it.
 */
export function recordRequest(businessId: string | null, path: string, now = new Date()): Promise<void> | null {
  const area = businessId ? areaOf(path) : null;
  return area ? countUse(businessId!, area, now) : null;
}

export type AreaUsage = {
  area: UsageAreaKey;
  label: string;
  feature: string | null;
  /** How many businesses used it in the last 30 days. */
  businesses: number;
  /** How many uses that was, in all. */
  uses: number;
};

/**
 * For the console: how many businesses used each area in the last 30 days (today and the 29 before,
 * Lagos days), and how many uses in all. Only counts: never which business.
 */
export async function usageLast30Days(now = new Date()): Promise<{ from: string; to: string; areas: AreaUsage[] }> {
  await connectDb();
  const to = today(now);
  const from = addDays(to, -(USAGE_DAYS - 1));
  const rows = await asPlatform(() =>
    FeatureUseModel.aggregate<{ _id: string; businesses: number; uses: number }>([
      { $match: { day: { $gte: from, $lte: to } } },
      { $group: { _id: { area: "$area", businessId: "$businessId" }, uses: { $sum: "$count" } } },
      { $group: { _id: "$_id.area", businesses: { $sum: 1 }, uses: { $sum: "$uses" } } },
    ]),
  );
  const byArea = new Map(rows.map((r) => [r._id, r]));
  const areas = USAGE_AREA_KEYS.map((area) => ({
    area,
    label: USAGE_AREAS[area].label,
    feature: USAGE_AREAS[area].feature,
    businesses: byArea.get(area)?.businesses ?? 0,
    uses: byArea.get(area)?.uses ?? 0,
  })).sort((a, b) => b.businesses - a.businesses || b.uses - a.uses || a.label.localeCompare(b.label));
  return { from, to, areas };
}
