import { LowStockCard } from "./low-stock-card";
import { OverviewBoard } from "./overview-board";
import { PickupCard } from "./pickup-card";
import { UsedNotBought } from "../inventory/_components/used-not-bought";
import { BatchAlerts } from "@/components/batch-alerts";
import { Checklist } from "@/components/onboarding/checklist";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { batchAlerts } from "@/lib/batches/alerts";
import { moneyScopeOf } from "@/lib/farms/service";
import { overview } from "@/lib/finance/overview";
import { checklistFor } from "@/lib/onboarding/checklist";
import { loadBatches, loadItems } from "@/lib/page-data";

/**
 * The Overview's parts (17.2): each awaits its own loader, so each card shows as soon as it's
 * ready. The farm's batches and stock are read once a request, however many cards use them.
 */
type Farms = { farmIds: string[] };

const batchesOf = (farmIds: string[]) => Promise.all(farmIds.map((f) => loadBatches(f)));
const itemsOf = async (farmIds: string[]) => (await Promise.all(farmIds.map((f) => loadItems(f)))).flat();

/** Getting started, for an owner who signed up and set up (nothing otherwise). */
export async function ChecklistPart({ user }: { user: CurrentUser }) {
  const data = await checklistFor(user);
  return data ? <Checklist data={data} /> : null;
}

/** Vaccines due, drug withdrawals and breeder flocks short of cocks, across every batch. */
export async function AlertsPart({ farmIds, day }: Farms & { day: string }) {
  const lists = await batchesOf(farmIds);
  const alerts = (await Promise.all(farmIds.map((f, i) => batchAlerts(f, lists[i], day)))).flat();
  return <BatchAlerts alerts={alerts} />;
}

/** Used and never bought: its own card. */
export async function UsedNotBoughtPart({ farmIds, linked }: Farms & { linked: boolean }) {
  return <UsedNotBought items={await itemsOf(farmIds)} linked={linked} />;
}

/** Booked chicks to collect, soonest first. */
export async function PickupPart({ farmIds, day }: Farms & { day: string }) {
  const batches = (await batchesOf(farmIds))
    .flat()
    .filter((b) => b.phase === "planned")
    .sort((a, b) => a.placedOn.localeCompare(b.placedOn));
  return <PickupCard batches={batches} today={day} />;
}

/** The money board: the period's money, the birds on the farm and where it's heading. */
export async function MoneyPart({
  user,
  day,
  asked,
  farmIds,
}: Farms & { user: CurrentUser; day: string; asked: PeriodRange }) {
  const [data, lists] = await Promise.all([
    moneyScopeOf(user).then((scope) => overview(scope, day, asked)),
    batchesOf(farmIds),
  ]);
  return (
    <OverviewBoard
      data={data}
      asked={asked}
      batches={lists.flat().filter((b) => b.phase === "active" || b.phase === "selling")}
    />
  );
}

/** What's left and running out (used and never bought has its own card). */
export async function LowStockPart({ farmIds }: Farms) {
  const low = (await itemsOf(farmIds)).filter((i) => i.low && i.onHand >= 0).sort((a, b) => a.onHand - b.onHand);
  return <LowStockCard items={low} />;
}
