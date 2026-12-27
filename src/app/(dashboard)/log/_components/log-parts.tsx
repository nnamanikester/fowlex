import { HatcheryDue } from "./hatchery-due";
import { LogScreens, type LogsSoFar, type LogStock } from "./log-screens";
import type { CurrentUser } from "@/lib/auth/current-user";
import { addDays } from "@/lib/dates";
import { hatcheryEvents } from "@/lib/hatchery/rules";
import { listSettings } from "@/lib/hatchery/settings";
import { loadBatches, loadHealth, loadItems, loadLogs } from "@/lib/page-data";

/**
 * The daily log's parts (17.4). The form shows as soon as the farm's growing batches are known;
 * its logs so far, health record and stock are sent on their way to it, each filling in as it
 * arrives, so nothing it needs to save waits on them. The stock is read once.
 */
type Props = { user: CurrentUser; today: string };

const growingOn = async (farmId: string) =>
  (await loadBatches(farmId)).filter((b) => b.phase === "active" || b.phase === "selling");

async function logsSoFar(farmId: string, today: string): Promise<LogsSoFar> {
  const batches = await growingOn(farmId);
  const logs = (await Promise.all(batches.map((b) => loadLogs(farmId, b.id)))).flat();
  return {
    // Today's and yesterday's logs for every batch on the farm, so the form opens them instantly.
    recent: logs.filter((l) => l.date >= addDays(today, -1)),
    // Where each batch's open bag of feed stood after the logs that counted bags.
    marks: logs
      .filter((l) => l.feedSource === "bags" && l.bagLeft !== null)
      .map((l) => ({ batchId: l.batchId, date: l.date, endDate: l.endDate, bagLeft: l.bagLeft! })),
    // Every log's days, so the simple screen knows which periods are already logged.
    logged: logs.map(({ batchId, date, endDate }) => ({ batchId, date, endDate })),
  };
}

async function healthOf(farmId: string) {
  const batches = await growingOn(farmId);
  return (await Promise.all(batches.map((b) => loadHealth(farmId, b.id)))).flat();
}

/** Feed and everything else in the store; each says whether it's logged every day (Phase 14). */
async function stockOf(farmId: string): Promise<LogStock> {
  const items = await loadItems(farmId);
  return {
    feeds: items
      .filter((i) => i.category === "feed" && !i.archived)
      .map(({ id, name, unit, unitKg, onHand, logDaily }) => ({ id, name, unit, unitKg, onHand, logDaily })),
    stock: items
      .filter((i) => i.category !== "feed" && i.category !== "chicks" && !i.archived)
      .map(({ id, name, unit, category, onHand, withdrawalDays, logDaily }) => ({
        id,
        name,
        unit,
        category,
        onHand,
        withdrawalDays,
        logDaily,
      })),
  };
}

/** The log itself: the batches first, the rest on its way. */
export async function LogPart({ user, today }: Props) {
  const batches = await growingOn(user.farmId);
  return (
    <LogScreens
      batches={batches}
      today={today}
      later={{
        logs: logsSoFar(user.farmId, today),
        health: healthOf(user.farmId),
        stock: stockOf(user.farmId),
      }}
    />
  );
}

/** Hatchery work today and tomorrow: candling, the move to the hatcher, hatch day. */
export async function HatcheryDuePart({ user, today }: Props) {
  const due = hatcheryEvents(await listSettings(user.farmId, today), today, addDays(today, 1));
  return <HatcheryDue events={due} today={today} />;
}
