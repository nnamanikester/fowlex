import { Suspense } from "react";
import type { Metadata } from "next";

import { HatcheryBoard } from "./_components/hatchery-board";
import { Incubators } from "./_components/incubators";
import { Hatched, Settings } from "./_components/settings";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { listAssets } from "@/lib/assets/service";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { hatcheryCosts, listIncubators } from "@/lib/hatchery/service";
import { hatcheryAnalytics } from "@/lib/hatchery/analytics";
import { setChoices } from "@/lib/hatchery/settings";
import { listHouses } from "@/lib/houses/service";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";

export const metadata: Metadata = { title: "Hatchery" };

export default function HatcheryPage({ searchParams }: PageProps<"/hatchery">) {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader
        title="Hatchery"
        description="Eggs set and chicks hatched, how well and at what cost, and what's coming up: then every setting."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Hatchery searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Hatchery({ searchParams }: Pick<PageProps<"/hatchery">, "searchParams">) {
  const user = await requireUser();
  if (user.allFarms || user.noFarm) return <FarmFirst title="Hatchery" what="hatchery" />;
  const today = await requestToday();
  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const period = readRange(query, today);
  const [incubators, assets, costs, data, choices, houses] = await Promise.all([
    listIncubators(user.farmId),
    listAssets(user.businessId, today),
    hatcheryCosts(user.farmId, today.slice(0, 7)),
    hatcheryAnalytics(user.farmId, period, today),
    setChoices(user.farmId, today),
    listHouses(user.farmId),
  ]);
  const canLog = can(user.role, "log.write");
  return (
    <HatcheryBoard data={data} period={period} view={readView(query.view)} query={query} today={today}>
      <Settings
        settings={data.settings}
        choices={choices}
        today={today}
        canLog={canLog}
        houses={houses
          .filter((h) => h.status !== "retired")
          .map((h) => ({ id: h.id, name: h.name, inUse: h.batchCount > 0 }))}
        canPlace={can(user.role, "batch.write")}
        start={canLog && one(query.set) ? { flockId: one(query.flock), collectedOn: one(query.collected) } : null}
      />
      <Hatched settings={data.settings} />
      <Incubators
        incubators={incubators}
        equipment={assets.filter((a) => a.kind === "incubator").map((a) => ({ id: a.id, name: a.name }))}
        costs={costs}
        canWrite={can(user.role, "batch.write")}
        canSpend={can(user.role, "expense.write")}
      />
    </HatcheryBoard>
  );
}
