import { Suspense } from "react";
import type { Metadata } from "next";

import { ComparePart } from "./_components/compare-part";
import { RequirePermission } from "../../_components/require-permission";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { ChooseFarm } from "@/components/choose-farm";
import { farmsInView } from "@/lib/farms/service";

export const metadata: Metadata = { title: "How the batches are doing" };

/** Every batch side by side, and all of them together as one: birds, health, growth and money. */
export default function ComparePage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader title="How the batches are doing" description="All of them together, then each one, side by side." />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Compare />
      </Suspense>
    </RequirePermission>
  );
}

async function Compare() {
  const user = await requireUser();
  const today = await requestToday();
  if (user.noFarm) return <ChooseFarm what="batches" />;
  const farms = await farmsInView(user);
  return (
    <Part fallback={<TableSkeleton rows={4} />} label="The batches side by side">
      <ComparePart user={user} farms={farms} today={today} />
    </Part>
  );
}
