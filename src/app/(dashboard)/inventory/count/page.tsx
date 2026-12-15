import { Suspense } from "react";
import type { Metadata } from "next";

import { StoreCount } from "./_components/store-count";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadItems, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Count the store" };

/** Counting the store, one thing at a time: for anyone who logs the farm's days. */
export default function CountPage({ searchParams }: PageProps<"/inventory/count">) {
  return (
    <RequirePermission permission="log.write">
      <PageHeader
        help="/inventory/count"
        title="Count the store"
        description="What's really on the shelves, one thing at a time."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Count searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Count({ searchParams }: Pick<PageProps<"/inventory/count">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Count the store" what="store" />;
  // Every farm in view: count one farm's store, chosen here, without leaving every farm.
  const { user, farms } = await pageFarm(signedIn, (await searchParams).farm);
  const today = await requestToday();
  // Everything kept in the store; chicks are counted in their batches, not on a shelf.
  const items = (await loadItems(user.farmId))
    .filter((i) => !i.archived && i.category !== "chicks")
    .map(({ id, name, unit }) => ({ id, name, unit }));
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="store" />
      <StoreCount items={items} today={today} canCheck={can(user.role, "inventory.write")} />
    </OnFarm>
  );
}
