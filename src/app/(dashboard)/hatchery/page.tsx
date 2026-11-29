import { Suspense } from "react";
import type { Metadata } from "next";

import { Incubators } from "./_components/incubators";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { listAssets } from "@/lib/assets/service";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { hatcheryCosts, listIncubators } from "@/lib/hatchery/service";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Hatchery" };

export default function HatcheryPage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader
        title="Hatchery"
        description="The incubators where breeder flocks' eggs are set to hatch, and what running them costs."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Hatchery />
      </Suspense>
    </RequirePermission>
  );
}

async function Hatchery() {
  const user = await requireUser();
  const today = await requestToday();
  const [incubators, assets, costs] = await Promise.all([
    listIncubators(user.farmId),
    listAssets(user.farmId, today),
    hatcheryCosts(user.farmId, today.slice(0, 7)),
  ]);
  return (
    <Incubators
      incubators={incubators}
      equipment={assets.filter((a) => a.kind === "incubator").map((a) => ({ id: a.id, name: a.name }))}
      costs={costs}
      canWrite={can(user.role, "batch.write")}
      canSpend={can(user.role, "expense.write")}
    />
  );
}
