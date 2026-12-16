import { Suspense } from "react";
import type { Metadata } from "next";

import { BatchesBoard } from "./_components/batches-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { BatchAlerts } from "@/components/batch-alerts";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { batchAlerts } from "@/lib/batches/alerts";
import { loadBatches, loadHouses, loadSuppliers, requestToday } from "@/lib/page-data";
import { ChooseFarm } from "@/components/choose-farm";
import { farmsInView } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Batches" };

export default function BatchesPage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader help="/batches" title="Batches" description="Every group of chicks from placement to sale." />
      <Suspense fallback={<PageSkeleton />}>
        <Batches />
      </Suspense>
    </RequirePermission>
  );
}

async function Batches() {
  const user = await requireUser();
  if (user.noFarm) return <ChooseFarm what="batches" />;
  const now = await requestToday();
  // Every farm in view (one, or all of theirs), each batch and house saying whose it is.
  const farms = await farmsInView(user);
  const [perFarm, suppliers] = await Promise.all([
    Promise.all(
      farms.map(async ({ id: farmId }) => {
        const [batches, houses] = await Promise.all([loadBatches(farmId), loadHouses(farmId)]);
        // What the batch pages warn about, for every batch at once.
        const alerts = await batchAlerts(farmId, batches, now);
        return {
          batches: batches.map((b) => ({ ...b, farmId })),
          houses: houses.map((h) => ({ ...h, farmId })),
          alerts,
        };
      }),
    ),
    can(user.role, "supplier.read") ? loadSuppliers(user.businessId) : Promise.resolve([]),
  ]);
  const batches = perFarm.flatMap((f) => f.batches);
  const houses = perFarm.flatMap((f) => f.houses);
  const alerts = perFarm.flatMap((f) => f.alerts);
  return (
    <BatchesBoard
      alerts={<BatchAlerts alerts={alerts} />}
      batches={batches}
      houses={houses}
      today={now}
      canWrite={can(user.role, "batch.write")}
      canManageHouses={can(user.role, "settings.manage")}
      hatcheries={suppliers
        .filter((s) => !s.archived)
        .map((s) => ({ id: s.id, name: s.name, chicks: s.supplies.includes("chicks"), payable: !!s.bank }))}
      canPay={can(user.role, "payout.send")}
    />
  );
}
