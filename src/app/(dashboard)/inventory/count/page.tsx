import { Suspense } from "react";
import type { Metadata } from "next";

import { CountPart } from "./_components/count-part";
import { RequirePermission } from "../../_components/require-permission";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Count the store" };

/** Counting what's left, on one screen: for anyone who logs the farm's days. */
export default function CountPage({ searchParams }: PageProps<"/inventory/count">) {
  return (
    <RequirePermission permission="log.write">
      <PageHeader
        help="/inventory/count"
        title="Count the store"
        description="What's left of the feed, shavings and charcoal: what was used comes off by itself."
      />
      <Suspense fallback={<ListCardSkeleton rows={4} />}>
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
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="store" />
      <Part fallback={<ListCardSkeleton rows={4} />} label="The count">
        <CountPart user={user} today={today} />
      </Part>
    </OnFarm>
  );
}
