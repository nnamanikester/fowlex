import { Suspense } from "react";
import type { Metadata } from "next";

import { BillingPage } from "./_components/billing-page";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { billingOverview } from "@/lib/billing/checkout";

export const metadata: Metadata = { title: "Billing" };

/** What the business pays Fowlex: its subscription, the price, choosing a plan and paying. Owners (Settings). */
export default function BillingSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Billing />
    </Suspense>
  );
}

async function Billing() {
  const actor = await requireUser();
  return <BillingPage data={await billingOverview(actor.businessId)} />;
}
