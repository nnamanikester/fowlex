import { Suspense } from "react";

import { PageSkeleton } from "./require-permission";
import { PageHeader, PausedSheet, UpgradeSheet } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadEntitlements } from "@/lib/page-data";
import { allows } from "@/lib/plans/entitlements";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";

/**
 * Shows `children` only when the business's plan includes `feature`; otherwise the page's name
 * and the calm locked state (UpgradeSheet) in their place, or, when Fowlex has paused it for every
 * business (Settings → Features), the paused state (PausedSheet), since upgrading wouldn't help.
 * The server decides, as the API does (requireFeature), so a locked page never shows what it holds.
 * `whilePaused`, when given, is shown instead of the paused state: a page that still lets a business
 * at what's its own while the feature is paused (the wallet's money).
 */
export function RequireFeature(props: {
  feature: FeatureKey;
  whilePaused?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FeatureGate {...props} />
    </Suspense>
  );
}

export async function FeatureGate({
  feature,
  whilePaused,
  children,
}: {
  feature: FeatureKey;
  whilePaused?: React.ReactNode;
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const entitlements = await loadEntitlements(user.businessId);
  if (allows(entitlements, feature)) return <>{children}</>;
  if (whilePaused && entitlements.paused?.includes(feature)) return <>{whilePaused}</>;
  return (
    <>
      <PageHeader title={FEATURES[feature].label} />
      {entitlements.paused?.includes(feature) ? (
        <PausedSheet feature={feature} />
      ) : (
        <UpgradeSheet feature={feature} canChangePlan={can(user.role, "settings.manage")} />
      )}
    </>
  );
}
