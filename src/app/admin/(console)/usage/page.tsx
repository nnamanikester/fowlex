import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { FeatureUsage } from "./_components/feature-usage";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";
import { usageLast30Days } from "@/lib/usage/service";

export const metadata: Metadata = { title: "Feature usage" };

/**
 * How many businesses used each part of Fowlex in the last 30 days (plan step 8.9): counts per
 * business, area and day only (src/lib/usage), never who did what, a record or an amount.
 */
export default function UsagePage() {
  return (
    <Allowed href="/usage">
      <PageHeader
        title="Feature usage"
        description="How many businesses used each part of Fowlex in the last 30 days. Counts only: never who, what or how much."
      />
      <Suspense>
        <Usage />
      </Suspense>
    </Allowed>
  );
}

async function Usage() {
  await connection();
  return <FeatureUsage usage={await usageLast30Days()} />;
}
