import { Suspense } from "react";
import type { Metadata } from "next";

import { BatchesTogether } from "./_components/batches-together";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { batchLines } from "@/lib/batches/compare";
import { requestToday } from "@/lib/page-data";
import { ChooseFarm } from "@/components/choose-farm";
import { farmsInView, onFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "How the batches are doing" };

/** Every batch side by side, and all of them together as one: birds, health, growth and money. */
export default function ComparePage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader title="How the batches are doing" description="All of them together, then each one, side by side." />
      <Suspense fallback={<PageSkeleton />}>
        <Compare />
      </Suspense>
    </RequirePermission>
  );
}

async function Compare() {
  const user = await requireUser();
  const today = await requestToday();
  // Costs, sales and profit are money: only for those who see it.
  const money = can(user.role, "finance.read");
  if (user.noFarm) return <ChooseFarm what="batches" />;
  // Every farm in view's batches, side by side.
  const farms = await farmsInView(user);
  const lines = (await Promise.all(farms.map((f) => batchLines(onFarm(user, f.id), { money }, today)))).flat();
  return <BatchesTogether lines={lines} />;
}
