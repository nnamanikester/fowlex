import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BatchDetail } from "./_components/batch-detail";
import type { Tab } from "./_components/batch-detail/helpers";
import { BatchTab } from "./_components/batch-tab";
import { RequirePermission } from "../../_components/require-permission";
import { DetailSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { FarmFirst } from "@/components/choose-farm";
import { OnFarm } from "@/components/on-farm";
import { recordFarm } from "@/lib/farms/service";
import { loadBatch, requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Batch" };

// The tabs' names here too: helpers.ts is the browser's, so its list can't be read on the server.
const TABS: Tab[] = ["overview", "logs", "health", "costs", "sales"];

export default function BatchPage({ params, searchParams }: PageProps<"/batches/[id]">) {
  return (
    <RequirePermission permission="batch.read">
      <Suspense fallback={<DetailSkeleton />}>
        <Batch params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

/**
 * One batch (17.3): its header with the batch alone, then only the open tab, which loads its own
 * data. The batch itself is read first: a missing one is not found.
 */
async function Batch({ params, searchParams }: PageProps<"/batches/[id]">) {
  const signedIn = await requireUser();
  const today = await requestToday();
  const { id } = await params;
  const { tab: asked } = await searchParams;
  if (signedIn.noFarm) return <FarmFirst title="Batch" what="batch" />;
  // While every farm is in view, the batch opens on its own farm (if it's one of theirs).
  const user = await recordFarm(signedIn, "Batch", id);
  if (!user) notFound();
  const batch = await loadBatch(user.farmId, id);
  if (!batch) notFound();
  const showCosts = can(user.role, "expense.read");
  const showSales = can(user.role, "sales.read");
  const known = TABS.includes(asked as Tab) ? (asked as Tab) : "overview";
  // A tab the person can't open shows the overview.
  const tab = (known === "costs" && !showCosts) || (known === "sales" && !showSales) ? "overview" : known;
  return (
    <OnFarm farmId={signedIn.allFarms ? user.farmId : null}>
      <BatchDetail
        batch={batch}
        today={today}
        tab={tab}
        canWrite={can(user.role, "batch.write")}
        canLog={can(user.role, "log.write")}
        canManageHouses={can(user.role, "settings.manage")}
        showCosts={showCosts}
        showSales={showSales}
      >
        <BatchTab key={tab} tab={tab} user={user} batch={batch} today={today} />
      </BatchDetail>
    </OnFarm>
  );
}
