import { cache } from "react";

import { HatcheryOnPhone, IncubatorsOnPhone } from "./hatchery-on-phone";
import { RunningCosts } from "./incubators";
import { Hatched, Settings } from "./settings";
import type { View } from "@/components/analytics";
import { ListCardSkeleton, Part } from "@/components/kit";
import type { PeriodRange } from "@/lib/analytics/period";
import { listAssets } from "@/lib/assets/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { hatcheryAnalytics } from "@/lib/hatchery/analytics";
import { hatcheryCosts, listIncubators } from "@/lib/hatchery/service";
import { setChoices } from "@/lib/hatchery/settings";
import { listHouses } from "@/lib/houses/service";

/**
 * The hatchery's parts (17.5): the calendar and analytics with every setting, the incubators, and
 * what running them cost this month, each loading on its own.
 */
type Props = { user: CurrentUser; today: string };
type Query = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Settings with their analytics, read once a request whichever part asks. */
const analyticsOf = cache((farmId: string, period: string, today: string) =>
  hatcheryAnalytics(farmId, JSON.parse(period) as PeriodRange, today),
);

/** The calendar, the analytics and every setting, with the incubators and their costs inside. */
export async function HatcheryPart({
  user,
  today,
  period,
  view,
  query,
}: Props & { period: PeriodRange; view: View; query: Query }) {
  const data = await analyticsOf(user.farmId, JSON.stringify(period), today);
  const canLog = can(user.role, "log.write");
  return (
    <HatcheryOnPhone
      farm={user.farmId}
      at={new Date().toISOString()}
      data={data}
      period={period}
      view={view}
      query={query}
      today={today}
    >
      <Part fallback={<ListCardSkeleton rows={2} />} label="Setting eggs">
        <SettingsPart
          user={user}
          today={today}
          settings={data.settings}
          start={canLog && one(query.set) ? { flockId: one(query.flock), collectedOn: one(query.collected) } : null}
        />
      </Part>
      <Hatched settings={data.settings} />
      <Part fallback={<ListCardSkeleton rows={2} />} label="The incubators">
        <IncubatorsPart user={user} today={today} />
      </Part>
    </HatcheryOnPhone>
  );
}

/** Setting eggs: what there is to set from, and the houses chicks can go to. */
async function SettingsPart({
  user,
  today,
  settings,
  start,
}: Props & {
  settings: Awaited<ReturnType<typeof hatcheryAnalytics>>["settings"];
  start: { flockId?: string; collectedOn?: string } | null;
}) {
  const [choices, houses] = await Promise.all([setChoices(user.farmId, today), listHouses(user.farmId)]);
  return (
    <Settings
      settings={settings}
      choices={choices}
      today={today}
      canLog={can(user.role, "log.write")}
      houses={houses
        .filter((h) => h.status !== "retired")
        .map((h) => ({ id: h.id, name: h.name, inUse: h.batchCount > 0, birds: h.occupied }))}
      canPlace={can(user.role, "batch.write")}
      start={start}
    />
  );
}

/** The incubators, with the month's running costs as their own part. */
async function IncubatorsPart({ user, today }: Props) {
  const [incubators, assets] = await Promise.all([
    listIncubators(user.farmId),
    listAssets(user.businessId, today, { kind: "incubator" }),
  ]);
  const canSpend = can(user.role, "expense.write");
  return (
    <IncubatorsOnPhone
      farm={user.farmId}
      at={new Date().toISOString()}
      incubators={incubators}
      equipment={assets.filter((a) => a.kind === "incubator").map((a) => ({ id: a.id, name: a.name }))}
      canWrite={can(user.role, "batch.write")}
      costs={
        <Part fallback={<ListCardSkeleton rows={1} />} label="This month's running costs">
          <CostsPart user={user} today={today} canSpend={canSpend} incubators={incubators.length} />
        </Part>
      }
    />
  );
}

async function CostsPart({ user, today, canSpend, incubators }: Props & { canSpend: boolean; incubators: number }) {
  const costs = await hatcheryCosts(user.farmId, today.slice(0, 7));
  return <RunningCosts costs={costs} canSpend={canSpend} incubators={incubators} />;
}
