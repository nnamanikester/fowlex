import { Suspense } from "react";
import type { Metadata } from "next";

import { StoreCount } from "./_components/store-count";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadItems, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";

export const metadata: Metadata = { title: "Count the store" };

/** Counting the store, one thing at a time: for anyone who logs the farm's days. */
export default function CountPage() {
  return (
    <RequirePermission permission="log.write">
      <PageHeader title="Count the store" description="What's really on the shelves, one thing at a time." />
      <Suspense fallback={<PageSkeleton />}>
        <Count />
      </Suspense>
    </RequirePermission>
  );
}

async function Count() {
  const user = await requireUser();
  if (user.allFarms || user.noFarm) return <FarmFirst title="Count the store" what="store" />;
  const today = await requestToday();
  // Everything kept in the store; chicks are counted in their batches, not on a shelf.
  const items = (await loadItems(user.farmId))
    .filter((i) => !i.archived && i.category !== "chicks")
    .map(({ id, name, unit }) => ({ id, name, unit }));
  return <StoreCount items={items} today={today} canCheck={can(user.role, "inventory.write")} />;
}
