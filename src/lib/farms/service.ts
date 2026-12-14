import "server-only";

import mongoose from "mongoose";

import { type CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import type { Scope } from "@/lib/finance/scope";
import { ALL_FARMS, canSeeAllFarms, farmsWithin } from "@/lib/farms/view";
import { farmOptions } from "@/lib/farms/options";

/** What someone's lists and sums cover: the farm they're on, or the whole business. */
export const scopeOf = (user: Pick<CurrentUser, "businessId" | "farmId" | "allFarms">): Scope => ({
  businessId: user.businessId,
  farmId: user.allFarms ? null : user.farmId,
});

/**
 * What someone's money cards cover: the chosen farm when the business has more than one, else the
 * whole business. With one farm, income that belongs to no batch (a sale from no batch) is still
 * that farm's business, so a lone farm's numbers are the business's.
 */
export async function moneyScopeOf(
  user: Pick<CurrentUser, "businessId" | "farmId" | "allFarms" | "noFarm">,
): Promise<Scope> {
  // Someone with no farm sees no farm's money.
  if (user.allFarms || user.noFarm) return scopeOf(user);
  const farms = await farmOptions(user.businessId);
  return farms.length > 1 ? scopeOf(user) : { businessId: user.businessId, farmId: null };
}

/** The farms someone is looking at: theirs, or every working farm of the business. */
export async function farmIdsOf(user: Pick<CurrentUser, "businessId" | "farmId" | "allFarms">) {
  if (!user.allFarms) return [user.farmId];
  return (await farmOptions(user.businessId)).map((f) => f.id);
}

/**
 * Checks a choice from the switcher: one of this person's farms, or every farm for those who see
 * the business's totals and work on every farm. Returns what to remember.
 */
export async function chooseFarm(actor: CurrentUser, chosen: unknown) {
  if (chosen === ALL_FARMS) {
    if (!canSeeAllFarms(actor.role, actor.access)) throw new HttpError(403, "forbidden", "Choose one of your farms.");
    return ALL_FARMS;
  }
  const farms = farmsWithin(actor.access, await farmOptions(actor.businessId));
  const farm = farms.find((f) => f.id === chosen);
  if (!farm) throw new HttpError(404, "not_found", "That farm isn't one of yours.");
  return farm.id;
}

/** The farm a farm record (a batch, a house, a stock item) is on, if it's this business's. */
export async function farmOfRecord(
  model: "Batch" | "House" | "InventoryItem",
  id: string,
  businessId: string,
): Promise<string | undefined> {
  if (!/^[a-f\d]{24}$/i.test(id)) return undefined;
  const doc = await mongoose.model<{ farmId: unknown }>(model).findOne({ _id: id, businessId }, { farmId: 1 }).lean();
  return doc?.farmId ? String(doc.farmId) : undefined;
}
