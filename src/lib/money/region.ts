import "server-only";

import type { ClientSession } from "mongoose";

import { type MoneyRegion, moneyConfig } from "./countries";
import { connectDb } from "@/lib/db";
import { HttpError } from "@/lib/auth/guard";
import { BusinessModel } from "@/models/business";

/**
 * A business's money region, from its record: the country and currency it signed up with (both
 * fixed for good). Every fee, limit and wallet is looked up by it; refused when Fowlex doesn't
 * move money there.
 */
export async function regionOfBusiness(businessId: unknown, session?: ClientSession): Promise<MoneyRegion> {
  await connectDb();
  const business = await BusinessModel.findOne({ _id: String(businessId) }, { countryCode: 1, currency: 1 })
    .session(session ?? null)
    .lean();
  if (!business) throw new HttpError(404, "not_found", "That business isn't here.");
  const region = { countryCode: business.countryCode, currency: business.currency };
  moneyConfig(region);
  return region;
}
