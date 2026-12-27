import { FarmDay } from "./farm-day";
import { HatcheryDue } from "./hatchery-due";
import type { CurrentUser } from "@/lib/auth/current-user";
import { addDays } from "@/lib/dates";
import { hatcheryEvents } from "@/lib/hatchery/rules";
import { listSettings } from "@/lib/hatchery/settings";
import { farmDayOn } from "@/lib/logs/farm-day";
import { loadBatches } from "@/lib/page-data";

/** The daily log's parts (17.4): the farm's day, and the hatchery's work beside it. */
type Props = { user: CurrentUser; today: string };

/** The farm's day: its batches with birds, and today's day if it's logged already. */
export async function LogPart({ user, today }: Props) {
  const [batches, saved] = await Promise.all([loadBatches(user.farmId), farmDayOn(user.farmId, today)]);
  const growing = batches
    .filter((b) => (b.phase === "active" || b.phase === "selling") && b.pickedUp && b.liveBirds > 0)
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }))
    .map(({ id, code, houseName, liveBirds, liveCocks, type, breeder, placedOn }) => ({
      id,
      code,
      houseName,
      liveBirds,
      liveCocks,
      type,
      breeder,
      placedOn,
    }));
  return <FarmDay batches={growing} today={today} saved={saved} />;
}

/** Hatchery work today and tomorrow: candling, the move to the hatcher, hatch day. */
export async function HatcheryDuePart({ user, today }: Props) {
  const due = hatcheryEvents(await listSettings(user.farmId, today), today, addDays(today, 1));
  return <HatcheryDue events={due} today={today} />;
}
