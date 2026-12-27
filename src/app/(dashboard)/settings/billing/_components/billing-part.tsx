import { BillingPage } from "./billing-page";
import type { CurrentUser } from "@/lib/auth/current-user";
import { billingOverview } from "@/lib/billing/checkout";
import type { FeatureKey } from "@/lib/plans/features";

/** What the business pays Fowlex: its plan, its use of it, the plans to move to and its payments (a part, 17.10). */
export async function BillingPart({ user, feature }: { user: CurrentUser; feature: FeatureKey | null }) {
  return <BillingPage data={await billingOverview(user.businessId)} feature={feature} />;
}
