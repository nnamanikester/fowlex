import { Suspense } from "react";
import type { Metadata } from "next";

import { HatcheryBoard } from "./_components/hatchery-board";
import { Incubators } from "./_components/incubators";
import { Hatched, Settings } from "./_components/settings";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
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
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Hatchery" };

export default function HatcheryPage({ searchParams }: PageProps<"/hatchery">) {
  return (
    <RequirePermission permission="batch.read">
      <RequireFeature feature="hatchery">
        <PageHeader
          help="/hatchery"
          title="Hatchery"
          description="Eggs set and chicks hatched, how well and at what cost, and what's coming up: then every setting."
        />
        <Suspense fallback={<PageSkeleton />}>
          <Hatchery searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Hatchery({ searchParams }: Pick<PageProps<"/hatchery">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Hatchery" what="hatchery" />;
  const today = await requestToday();
  const query = await searchParams;
  // Every farm in view: one farm's hatchery, chosen here, without leaving every farm; what's set
  // or added goes to it.
  const { user, farms } = await pageFarm(signedIn, query.farm);
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const period = readRange(query, today);
  const [incubators, assets, costs, data, choices, houses] = await Promise.all([
    listIncubators(user.farmId),
    listAssets(user.businessId, today, { kind: "incubator" }),
    hatcheryCosts(user.farmId, today.slice(0, 7)),
    hatcheryAnalytics(user.farmId, period, today),
    setChoices(user.farmId, today),
    listHouses(user.farmId),
  ]);
  const canLog = can(user.role, "log.write");
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="hatchery" />
      <HatcheryBoard data={data} period={period} view={readView(query.view)} query={query} today={today}>
        <Settings
          settings={data.settings}
          choices={choices}
          today={today}
          canLog={canLog}
          houses={houses
            .filter((h) => h.status !== "retired")
            .map((h) => ({ id: h.id, name: h.name, inUse: h.batchCount > 0, birds: h.occupied }))}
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
    </OnFarm>
  );
}
