import { Suspense } from "react";

import { PageSkeleton } from "./require-permission";
import { PageHeader, UpgradeSheet } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadEntitlements } from "@/lib/page-data";
import { allows } from "@/lib/plans/entitlements";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";

/**
 * Shows `children` only when the business's plan includes `feature`; otherwise the page's name
 * and the calm locked state (UpgradeSheet) in their place. The server decides, as the API does
 * (requireFeature), so a locked page never shows what it holds.
 */
export function RequireFeature(props: { feature: FeatureKey; children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FeatureGate {...props} />
    </Suspense>
  );
}

export async function FeatureGate({ feature, children }: { feature: FeatureKey; children: React.ReactNode }) {
  const user = await requireUser();
  if (allows(await loadEntitlements(user.businessId), feature)) return <>{children}</>;
  return (
    <>
      <PageHeader title={FEATURES[feature].label} />
      <UpgradeSheet feature={feature} canChangePlan={can(user.role, "settings.manage")} />
    </>
  );
}
