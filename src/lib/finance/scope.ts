import "server-only";

import { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { FarmModel } from "@/models/farm";

/**
 * Whose money a sum covers: one farm of a business, or the whole business (`farmId` null). A
 * signed-in person is a scope (their business, the farm they're on).
 *
 * A farm's sums are its own batches' income and costs, its own shared costs, and its batches' part
 * of the costs the whole business shares. What belongs to no farm (income from no batch, a shared
 * cost with no birds anywhere to go to) is only in the business's. The farms' profits and that add
 * up to the business's.
 */
export type Scope = { businessId: string; farmId: string | null };

/** One farm, with its business. */
export type FarmScope = { businessId: string; farmId: string };

/** The whole business, every farm of it. */
export const wholeBusiness = (businessId: string): Scope => ({ businessId, farmId: null });

/** The farms a scope covers: its own, or all of the business's. */
export async function farmsOf(scope: Scope): Promise<Types.ObjectId[]> {
  if (scope.farmId) return [new Types.ObjectId(scope.farmId)];
  await connectDb();
  const farms = await FarmModel.find({ businessId: scope.businessId }, { _id: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  return farms.map((f) => f._id);
}

/** A filter for records that may be one farm's or the whole business's (expenses, assets). */
export const eitherFilter = (scope: Scope) =>
  scope.farmId ? { farmId: new Types.ObjectId(scope.farmId) } : { businessId: new Types.ObjectId(scope.businessId) };
