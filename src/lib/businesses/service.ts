import { randomBytes } from "node:crypto";

import type { ClientSession, Types } from "mongoose";

import { SLUG_MAX, slugify } from "./slug";
import { startSubscription } from "@/lib/billing/start";
import { type CountryCode, DEFAULT_COUNTRY, regionOf } from "@/lib/regions";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { openBusinessWallet } from "@/lib/wallets/open";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";

export type NewBusiness = {
  name: string;
  countryCode?: CountryCode;
  /** What its slug should be based on, when not its name (an order link it already has). */
  slugFrom?: string;
  /**
   * The plan it chose at sign-up (a plan's key): it goes on that plan's current version and its
   * billing starts (a trial, when the plan has one; src/lib/billing/start.ts). Left out, it's on
   * the default plan with no subscription yet (a business made by a migration or a test).
   */
  plan?: string;
  /** How it pays for that plan, monthly unless it says. */
  interval?: "monthly" | "yearly";
  /**
   * It signed up and its owner sets it up next (src/lib/onboarding): not set up yet, so the
   * dashboard sends its owners to /setup. Left out, it's set up already.
   */
  setup?: boolean;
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

/**
 * The plan a new business gets: the current version of the one it chose, else of the default plan
 * (none while no plans exist).
 */
async function planFor(key: string | undefined, session?: ClientSession) {
  return PlanModel.findOne(key ? { key, current: true } : { current: true, isDefault: true }, {
    _id: 1,
    farmsIncluded: 1,
    trial: 1,
  })
    .session(session ?? null)
    .lean();
}

/**
 * A new business in its country, with that country's currency, timezone and locale, on the plan
 * it chose (its billing started), or the default plan, with its ₦0 wallet.
 */
export async function createBusiness(input: NewBusiness, session?: ClientSession) {
  const name = input.name.trim();
  const plan = await planFor(input.plan, session);
  if (input.plan && !plan) throw new Error(`There's no plan called ${input.plan}.`);
  const [business] = await BusinessModel.create(
    [
      {
        name,
        slug: await uniqueSlug(input.slugFrom || name, session),
        ...regionOf(input.countryCode ?? DEFAULT_COUNTRY),
        planId: plan?._id ?? null,
        setupDoneAt: input.setup ? null : new Date(),
      },
    ],
    { session },
  );
  // Its wallet, at ₦0, in its country and currency (src/lib/wallets): made with it, or not at all.
  await openBusinessWallet(
    business._id,
    { countryCode: business.countryCode, currency: business.currency },
    { session },
  );
  if (input.plan && plan)
    await startSubscription(
      business._id,
      {
        id: String(plan._id),
        farmsIncluded: plan.farmsIncluded ?? null,
        trial: { on: !!plan.trial?.on, days: plan.trial?.days ?? 0, cardNeeded: !!plan.trial?.cardNeeded },
      },
      { session, interval: input.interval },
    );
  return business;
}

/** A new farm in `businessId`. */
export async function createFarm(businessId: Types.ObjectId | string, input: NewFarm, session?: ClientSession) {
  const [farm] = await FarmModel.create([{ businessId, ...input }], { session });
  return farm;
}
