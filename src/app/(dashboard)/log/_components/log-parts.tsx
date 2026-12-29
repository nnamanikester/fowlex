import { FarmDay } from "./farm-day";
import { HatcheryDue } from "./hatchery-due";
import type { CurrentUser } from "@/lib/auth/current-user";
import { addDays } from "@/lib/dates";
import { hatcheryEvents } from "@/lib/hatchery/rules";
import { listSettings } from "@/lib/hatchery/settings";
import { USE_OF } from "@/lib/inventory/rules";
import { dosesDue, farmDayOn } from "@/lib/logs/farm-day";
import { loadBatches, loadItems } from "@/lib/page-data";

/** The daily log's parts (17.4): the farm's day, and the hatchery's work beside it. */
type Props = { user: CurrentUser; today: string };

/**
 * The farm's day: its batches with birds, today's day if it's logged already, the medicine and
 * vaccines in the store, and the vaccines due today (their batches ticked to start).
 */
export async function LogPart({ user, today }: Props) {
  const [batches, saved, items] = await Promise.all([
    loadBatches(user.farmId),
    farmDayOn(user.farmId, today),
    loadItems(user.farmId),
  ]);
  const open = batches
    .filter((b) => (b.phase === "active" || b.phase === "selling") && b.pickedUp && b.liveBirds > 0)
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  const due = await dosesDue(user.farmId, open, today);
  const medicines = items
    .filter((i) => (i.category === "medication" || i.category === "vaccine") && !i.archived)
    .map(({ id, name, unit, category, withdrawalDays }) => ({ id, name, unit, category, withdrawalDays }));
  // What the store counts (feed, shavings, charcoal…): what can finish.
  const store = items
    .filter((i) => USE_OF[i.category] === "counted" && !i.archived)
    .map(({ id, name, unit, category }) => ({ id, name, unit, category }));
  const growing = open.map(
    ({ id, code, houseName, liveBirds, liveCocks, type, breeder, placedOn, ageAtPlacementDays }) => ({
      id,
      code,
      houseName,
      liveBirds,
      liveCocks,
      type,
      breeder,
      placedOn,
      ageAtPlacementDays,
    }),
  );
  return <FarmDay batches={growing} today={today} saved={saved} medicines={medicines} due={due} store={store} />;
}

/** Hatchery work today and tomorrow: candling, the move to the hatcher, hatch day. */
export async function HatcheryDuePart({ user, today }: Props) {
  const due = hatcheryEvents(await listSettings(user.farmId, today), today, addDays(today, 1));
  return <HatcheryDue events={due} today={today} />;
}
