import { asPlatform, inBusiness } from "./context";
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
 */
export async function everyBusiness(job: () => Promise<number>, { needs }: { needs?: FeatureKey } = {}) {
  const businesses = await asPlatform(() =>
    BusinessModel.find({ status: "active" }, { _id: 1 }).sort({ _id: 1 }).lean(),
  );
  let total = 0;
  for (const { _id } of businesses) {
    if (needs && !allows(await workOutEntitlements(_id), needs)) continue;
    total += await inBusiness(_id, job);
  }
  return total;
}
