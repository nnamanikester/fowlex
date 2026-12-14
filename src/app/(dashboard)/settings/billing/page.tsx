import { Suspense } from "react";
import type { Metadata } from "next";

import { BillingPage } from "./_components/billing-page";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { billingOverview } from "@/lib/billing/checkout";
import { type FeatureKey, isFeature } from "@/lib/plans/features";

export const metadata: Metadata = { title: "Billing" };

/**
 * What the business pays Fowlex: its plan and how much of it it uses, the plans to move to (the
 * one that fits it best recommended), and its payments. Owners (Settings). `?feature=` comes from
 * a locked feature's "See plans": the plan that unlocks it is shown first.
 */
export default function BillingSettingsPage({ searchParams }: PageProps<"/settings/billing">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Billing searchParams={searchParams} />
    </Suspense>
  );
}

async function Billing({ searchParams }: { searchParams: PageProps<"/settings/billing">["searchParams"] }) {
  const actor = await requireUser();
  const asked = (await searchParams).feature;
  const feature: FeatureKey | null = isFeature(asked) ? asked : null;
  return <BillingPage data={await billingOverview(actor.businessId)} feature={feature} />;
}
