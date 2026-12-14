import { asPlatform, inBusiness } from "./context";
import { businessReadOnly } from "@/lib/billing/subscriptions";
import { allows, workOutEntitlements } from "@/lib/plans/entitlements";
import type { FeatureKey } from "@/lib/plans/features";
import { BusinessModel } from "@/models/business";

/**
 * Runs a scheduled job once for each active business, inside that business: every query the job
 * makes is held to it, so a job can never mix two businesses' records, and a scan "across all
 * farms" is one business's farms at a time. Returns the sum of what each turn counted.
 *
 * A job for one feature (`needs`) skips businesses whose plan doesn't include it: their records
 * stay as they are, and the job picks them up again if the feature comes back.
 *
 * A job that makes records (`writes`: recurring expenses, forecast snapshots) skips a business that
 * only reads (its subscription unpaid, src/lib/billing/status.ts isReadOnly), as a person there
 * would be refused; reminders and reads still run. It picks the business up again once it's paid.
 */
export async function everyBusiness(
  job: () => Promise<number>,
  { needs, writes = false }: { needs?: FeatureKey; writes?: boolean } = {},
) {
  const businesses = await asPlatform(() =>
    BusinessModel.find({ status: "active" }, { _id: 1 }).sort({ _id: 1 }).lean(),
  );
  let total = 0;
  for (const { _id } of businesses) {
    if (needs && !allows(await workOutEntitlements(_id), needs)) continue;
    if (writes && (await businessReadOnly(_id))) continue;
    total += await inBusiness(_id, job);
  }
  return total;
}
