import "server-only";

import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";

/**
 * Whether a business is open on Fowlex (plan step 7.5). A business Fowlex suspended (for fraud or
 * abuse; src/lib/admin/suspension.ts) is closed to everyone but Fowlex's staff until it's restored:
 *
 * - nobody signs in to it, and sessions already open end (membershipsOf, lookUpUser);
 * - its customers see it's unavailable on its pay links and order page, and can't pay or order;
 * - scheduled jobs skip it: everyBusiness runs only for active businesses, and the daily billing
 *   job's renewals, trials, retries and reminders leave it be (withoutSuspended).
 *
 * Nothing of it is changed or lost: restoring opens it again as it was.
 */

/** What its customers are told while it's suspended. */
export const UNAVAILABLE = "This business isn't available on Fowlex right now. Please contact them directly.";

/** Whether the business is open: active (not suspended, not closed). */
export async function businessIsOpen(businessId: unknown) {
  await connectDb();
  const b = await BusinessModel.findOne({ _id: String(businessId) }, { status: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  return b?.status === "active";
}

/** Refuses a customer's payment or order to a business that isn't open (403 unavailable). */
export async function requireOpen(businessId: unknown) {
  if (!(await businessIsOpen(businessId))) throw new HttpError(403, "unavailable", UNAVAILABLE);
}

/** The subscriptions (or anything with a businessId) whose business isn't suspended, in order. */
export async function withoutSuspended<T extends { businessId?: unknown }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  await connectDb();
  const suspended = await BusinessModel.find(
    { _id: { $in: rows.map((r) => String(r.businessId)) }, status: "suspended" },
    { _id: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .lean();
  const out = new Set(suspended.map((b) => String(b._id)));
  return rows.filter((r) => !out.has(String(r.businessId)));
}
