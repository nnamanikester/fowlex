import { Suspense } from "react";
import { redirect } from "next/navigation";

import { LowStockCard } from "./_components/low-stock-card";
import { UsedNotBought } from "./inventory/_components/used-not-bought";
import { PickupCard } from "./_components/pickup-card";
import { OverviewBoard } from "./_components/overview-board";
import { PageSkeleton } from "./_components/require-permission";
import { BatchAlerts } from "@/components/batch-alerts";
import { Checklist } from "@/components/onboarding/checklist";
import { checklistFor } from "@/lib/onboarding/checklist";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can, homeFor } from "@/lib/auth/permissions";
import { batchAlerts } from "@/lib/batches/alerts";
import { readRange } from "@/lib/analytics/period";
import { farmIdsOf, moneyScopeOf } from "@/lib/farms/service";
import { overview } from "@/lib/finance/overview";
import { loadBatches, loadItems, requestToday } from "@/lib/page-data";

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  // The overview is money; staff land on their daily log instead.
  const user = await requireUser();
  const now = await requestToday();
  if (!can(user.role, "finance.read")) redirect(homeFor(user.role));
  // The money cards' period: this month, unless another is chosen.
  const asked = readRange(await searchParams, now, "month");
  // One farm's stock and batches, or every farm's when all are in view.
  const farmIds = await farmIdsOf(user);
  const [itemLists, batchLists, data, gettingStarted] = await Promise.all([
    Promise.all(farmIds.map((f) => loadItems(f))),
    Promise.all(farmIds.map((f) => loadBatches(f))),
    moneyScopeOf(user).then((scope) => overview(scope, now, asked)),
    checklistFor(user),
  ]);
  const items = itemLists.flat();
  const batches = batchLists.flat();
  // Used and never bought has its own card; low is what's left, and running out.
  const low = items.filter((i) => i.low && i.onHand >= 0).sort((a, b) => a.onHand - b.onHand);
  const toPickUp = batches.filter((b) => b.phase === "planned").sort((a, b) => a.placedOn.localeCompare(b.placedOn));
  // Vaccines due, drug withdrawals and breeder flocks short of cocks, across every batch.
  const alerts = (await Promise.all(farmIds.map((f, i) => batchAlerts(f, batchLists[i], now)))).flat();
  return (
    <>
      <PageHeader
        help="/"
        title="Overview"
        description={
          user.allFarms
            ? "Money at a glance across every farm, their batches and what needs attention."
            : "Money at a glance, the batches on the farm and what needs attention."
        }
      />
      <div className="space-y-4">
        {gettingStarted && <Checklist data={gettingStarted} />}
        <BatchAlerts alerts={alerts} />
        <UsedNotBought items={items} linked={can(user.role, "expense.write")} />
        <PickupCard batches={toPickUp} today={now} />
        <OverviewBoard
          data={data}
          asked={asked}
          batches={batches.filter((b) => b.phase === "active" || b.phase === "selling")}
        />
        <LowStockCard items={low} />
      </div>
    </>
  );
}
