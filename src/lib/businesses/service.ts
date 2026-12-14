import { randomBytes } from "node:crypto";

import type { ClientSession, Types } from "mongoose";

import { SLUG_MAX, slugify } from "./slug";
import { type CountryCode, DEFAULT_COUNTRY, regionOf } from "@/lib/regions";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";

export type NewBusiness = {
  name: string;
  countryCode?: CountryCode;
  /** What its slug should be based on, when not its name (an order link it already has). */
  slugFrom?: string;
};
export type NewFarm = { name: string; address?: string; state?: string };

/**
 * A slug no other business has: the name's own, or with a short random tail when it's taken
 * ("green-acres-k3f9"). Taken slugs include closed and deleted businesses, so an old link never
 * starts pointing at someone else.
 */
export async function uniqueSlug(name: string, session?: ClientSession) {
  const base = slugify(name) || "farm";
  const taken = async (slug: string) =>
    !!(await BusinessModel.exists({ slug })
      .setOptions({ withDeleted: true, ...ALL_BUSINESSES })
      .session(session ?? null));
  if (!(await taken(base))) return base;
  for (;;) {
    const slug = `${base.slice(0, SLUG_MAX - 5)}-${randomBytes(3).toString("hex").slice(0, 4)}`;
    if (!(await taken(slug))) return slug;
  }
}

/** The plan a new business gets: the current default plan's version (none while no plans exist). */
async function defaultPlanId(session?: ClientSession) {
  const plan = await PlanModel.findOne({ current: true, isDefault: true }, { _id: 1 })
    .session(session ?? null)
    .lean();
  return plan?._id ?? null;
}

/**
 * A new business in its country, with that country's currency, timezone and locale, on the
 * default plan.
 */
export async function createBusiness(input: NewBusiness, session?: ClientSession) {
  const name = input.name.trim();
  const [business] = await BusinessModel.create(
    [
      {
        name,
        slug: await uniqueSlug(input.slugFrom || name, session),
        ...regionOf(input.countryCode ?? DEFAULT_COUNTRY),
        planId: await defaultPlanId(session),
      },
    ],
    { session },
  );
  return business;
}

/** A new farm in `businessId`. */
export async function createFarm(businessId: Types.ObjectId | string, input: NewFarm, session?: ClientSession) {
  const [farm] = await FarmModel.create([{ businessId, ...input }], { session });
  return farm;
}
