import { Suspense } from "react";
import { redirect } from "next/navigation";

import { OverviewBoardSkeleton } from "./_components/overview-board-skeleton";
import {
  AlertsPart,
  ChecklistPart,
  LowStockPart,
  MoneyPart,
  PickupPart,
  UsedNotBoughtPart,
} from "./_components/overview-parts";
import { PageSkeleton } from "./_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can, homeFor } from "@/lib/auth/permissions";
import { readRange } from "@/lib/analytics/period";
import { farmIdsOf } from "@/lib/farms/service";
import { requestToday } from "@/lib/page-data";

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The Overview: the header at once, then each card as its own part. The cards that show only when
 * there's something to say (alerts, chicks to pick up, low stock) wait with no skeleton, so nothing
 * flashes and vanishes; the money board keeps its shape while it loads.
 */
async function Overview({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  // The overview is money; staff land on their daily log instead.
  const user = await requireUser();
  const day = await requestToday();
  if (!can(user.role, "finance.read")) redirect(homeFor(user.role));
  // The money cards' period: this month, unless another is chosen.
  const asked = readRange(await searchParams, day, "month");
  // One farm's stock and batches, or every farm's when all are in view.
  const farmIds = await farmIdsOf(user);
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
        <Part fallback={null} label="Getting started">
          <ChecklistPart user={user} />
        </Part>
        <Part fallback={null} label="Batches that need attention">
          <AlertsPart farmIds={farmIds} day={day} />
        </Part>
        <Part fallback={null} label="Used and never bought">
          <UsedNotBoughtPart farmIds={farmIds} linked={can(user.role, "expense.write")} />
        </Part>
        <Part fallback={null} label="Chicks to pick up">
          <PickupPart farmIds={farmIds} day={day} />
        </Part>
        <Part fallback={<OverviewBoardSkeleton />} label="The money board">
          <MoneyPart user={user} day={day} asked={asked} farmIds={farmIds} />
        </Part>
        <Part fallback={null} label="Running low">
          <LowStockPart farmIds={farmIds} />
        </Part>
      </div>
    </>
  );
}
