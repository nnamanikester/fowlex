import { asPlatform, inBusiness } from "./context";
import { BusinessModel } from "@/models/business";

/**
 * Runs a scheduled job once for each active business, inside that business: every query the job
 * makes is held to it, so a job can never mix two businesses' records, and a scan "across all
 * farms" is one business's farms at a time. Returns the sum of what each turn counted.
 */
export async function everyBusiness(job: () => Promise<number>) {
  const businesses = await asPlatform(() =>
    BusinessModel.find({ status: "active" }, { _id: 1 }).sort({ _id: 1 }).lean(),
  );
  let total = 0;
  for (const { _id } of businesses) total += await inBusiness(_id, job);
  return total;
}
