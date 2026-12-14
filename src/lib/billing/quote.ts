import "server-only";

import type { ClientSession } from "mongoose";

import { dealAt } from "./deals";
import { platformSettings } from "./platform";
import { type Price, priceOf } from "./price";
import type { Interval } from "./status";
import { HttpError } from "@/lib/auth/guard";
import { planById, type PlanView } from "@/lib/plans/service";

/**
 * What a business pays, worked out on the server with what's true at `at`: the plan version, its
 * deal in force then, and Fowlex's VAT now. Checkout, renewals, trials ending and the console all
 * charge or show this, through priceOf().
 */
export async function quoteFor(
  businessId: unknown,
  {
    planId,
    interval,
    farms,
    at = new Date(),
    session,
  }: { planId: unknown; interval: Interval; farms: number; at?: Date; session?: ClientSession },
): Promise<{ plan: PlanView; price: Price }> {
  const plan = await planById(planId, session);
  if (!plan) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const [deal, settings] = await Promise.all([dealAt(businessId, at, session), platformSettings()]);
  return { plan, price: priceOf({ plan, interval, farms, deal, settings }) };
}
