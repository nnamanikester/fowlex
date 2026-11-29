import { Suspense } from "react";
import type { Metadata } from "next";

import { Incubators } from "./_components/incubators";
import { Hatched, Settings } from "./_components/settings";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { listAssets } from "@/lib/assets/service";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { hatcheryCosts, listIncubators } from "@/lib/hatchery/service";
import { HATCH_FROM_DAY } from "@/lib/hatchery/rules";
import { hatchCostSoFar, listSettings, setChoices } from "@/lib/hatchery/settings";
import { listHouses } from "@/lib/houses/service";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Hatchery" };

export default function HatcheryPage({ searchParams }: PageProps<"/hatchery">) {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader
        title="Hatchery"
        description="Breeder flocks' eggs in the incubators, when they hatch, and what running the incubators costs."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Hatchery searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Hatchery({ searchParams }: Pick<PageProps<"/hatchery">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const [incubators, assets, costs, settings, choices, houses] = await Promise.all([
    listIncubators(user.farmId),
    listAssets(user.farmId, today),
    hatcheryCosts(user.farmId, today.slice(0, 7)),
    listSettings(user.farmId, today),
    setChoices(user.farmId, today),
    listHouses(user.farmId),
  ]);
  // What hatching today would cost, for settings due to hatch.
  const due = settings.filter((s) => s.status === "incubating" && s.day >= HATCH_FROM_DAY);
  const hatchCosts = Object.fromEntries(
    await Promise.all(due.map(async (s) => [s.id, await hatchCostSoFar(user.farmId, s.id, today)] as const)),
  );
  const canLog = can(user.role, "log.write");
  return (
    <div className="space-y-4">
      <Settings
        settings={settings}
        choices={choices}
        today={today}
        canLog={canLog}
        costs={
          Object.fromEntries(Object.entries(hatchCosts).filter(([, c]) => c !== null)) as Record<
            string,
            { eggValueKobo: number; hatcheryKobo: number }
          >
        }
        houses={houses
          .filter((h) => h.status !== "retired")
          .map((h) => ({ id: h.id, name: h.name, inUse: h.batchCount > 0 }))}
        canPlace={can(user.role, "batch.write")}
        start={canLog && one(query.set) ? { flockId: one(query.flock), collectedOn: one(query.collected) } : null}
      />
      <Hatched settings={settings} />
      <Incubators
        incubators={incubators}
        equipment={assets.filter((a) => a.kind === "incubator").map((a) => ({ id: a.id, name: a.name }))}
        costs={costs}
        canWrite={can(user.role, "batch.write")}
        canSpend={can(user.role, "expense.write")}
      />
    </div>
  );
}
