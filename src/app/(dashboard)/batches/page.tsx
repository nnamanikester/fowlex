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
import { FarmFirst } from "@/components/choose-farm";

export const metadata: Metadata = { title: "Batches" };

export default function BatchesPage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader title="Batches" description="Every group of chicks from placement to sale." />
      <Suspense fallback={<PageSkeleton />}>
        <Batches />
      </Suspense>
    </RequirePermission>
  );
}

async function Batches() {
  const user = await requireUser();
  if (user.allFarms || user.noFarm) return <FarmFirst title="Batches" what="batches" />;
  const now = await requestToday();
  const [batches, houses, suppliers] = await Promise.all([
    loadBatches(user.farmId),
    loadHouses(user.farmId),
    can(user.role, "supplier.read") ? loadSuppliers(user.businessId) : Promise.resolve([]),
  ]);
  // What the batch pages warn about, for every batch at once.
  const alerts = await batchAlerts(user.farmId, batches, now);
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
