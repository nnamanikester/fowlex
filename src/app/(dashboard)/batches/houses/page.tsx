import { Suspense } from "react";
import type { Metadata } from "next";

import { HousesPart, HousesSkeleton } from "./_components/houses-list";
import { RequirePermission } from "../../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { ChooseFarm } from "@/components/choose-farm";
import { farmsInView } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Houses" };

export default function HousesPage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader title="Houses" description="Every house on the farm, how full it is, and what's in it." />
      <Suspense fallback={<HousesSkeleton />}>
        <Houses />
      </Suspense>
    </RequirePermission>
  );
}

async function Houses() {
  const user = await requireUser();
  if (user.noFarm) return <ChooseFarm what="houses" />;
  const farms = await farmsInView(user);
  return (
    <Part fallback={<HousesSkeleton />} label="The houses">
      <HousesPart user={user} farms={farms} />
    </Part>
  );
}
