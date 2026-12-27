import { Suspense } from "react";
import type { Metadata } from "next";

import { BillingPart } from "./_components/billing-part";
import { Part } from "@/components/kit";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { type FeatureKey, isFeature } from "@/lib/plans/features";

export const metadata: Metadata = { title: "Billing" };

/**
 * What the business pays Fowlex: its plan and how much of it it uses, the plans to move to (the
 * one that fits it best recommended), and its payments. Owners (Settings). `?feature=` comes from
 * a locked feature's "See plans": the plan that unlocks it is shown first.
 */
export default function BillingSettingsPage({ searchParams }: PageProps<"/settings/billing">) {
  return (
    <Suspense fallback={<PageSkeleton title={false} />}>
      <Billing searchParams={searchParams} />
    </Suspense>
  );
}

async function Billing({ searchParams }: { searchParams: PageProps<"/settings/billing">["searchParams"] }) {
  const user = await requireUser();
  const asked = (await searchParams).feature;
  const feature: FeatureKey | null = isFeature(asked) ? asked : null;
  return (
    <Part fallback={<PageSkeleton title={false} />} label="Billing">
      <BillingPart user={user} feature={feature} />
    </Part>
  );
}
