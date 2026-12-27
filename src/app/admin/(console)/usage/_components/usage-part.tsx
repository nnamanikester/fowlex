import { FeatureUsage } from "./feature-usage";
import { usageLast30Days } from "@/lib/usage/service";

/** How many businesses used each part in the last 30 days (a part, 17.12). */
export async function UsagePart() {
  return <FeatureUsage usage={await usageLast30Days()} />;
}
