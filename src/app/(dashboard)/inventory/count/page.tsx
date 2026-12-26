import { Suspense } from "react";
import type { Metadata } from "next";

import { StoreCount } from "./_components/store-count";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { countDayOf } from "@/lib/inventory/counts";
import { checkMarginOf } from "@/lib/inventory/store-check";
import { COUNTED_CATEGORIES, USE_OF } from "@/lib/inventory/rules";
import { loadItems, requestToday } from "@/lib/page-data";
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
  // What's counted, not measured (Phase 14): feed, shavings, charcoal and the like, and any the farm
  // logs every day too (a count then corrects the difference). Drugs and vaccines are counted on
  // their own page; eggs and chicks come and go by themselves.
  const [all, countDay, checkMargin] = await Promise.all([
    loadItems(user.farmId),
    countDayOf(user.farmId),
    user.role === "owner" ? checkMarginOf(user.farmId) : Promise.resolve(null),
  ]);
  const items = all
    .filter((i) => !i.archived && USE_OF[i.category] === "counted")
    // Feed first, then shavings, disinfectant, fuel…: the order people walk the store.
    .sort((a, b) => COUNTED_CATEGORIES.indexOf(a.category) - COUNTED_CATEGORIES.indexOf(b.category))
    .map(({ id, name, unit }) => ({ id, name, unit }));
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="store" />
      <StoreCount
        items={items}
        today={today}
        canCheck={can(user.role, "inventory.write")}
        countDay={countDay}
        checkMargin={checkMargin}
      />
    </OnFarm>
  );
}
