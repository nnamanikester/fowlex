import { addDays } from "@/lib/dates";

import { TRANSFER_DAY } from "./incubators";
import { type SettingStatus } from "./stages";

/** The days the work is due: candle on day 7 (to day 10), move to the hatcher on day 18, hatch on day 21. */
export const CANDLE_DAY = 7;
export const HATCHERY_TASKS = ["candle", "transfer", "hatch"] as const;
export type HatcheryTask = (typeof HATCHERY_TASKS)[number];
export const TASK_LABELS: Record<HatcheryTask, string> = {
  candle: "Candle",
  transfer: "Move to the hatcher",
  hatch: "Hatch day",
};

export type HatcheryEvent = {
  date: string;
  task: HatcheryTask;
  settingId: string;
  number: string;
  eggs: number;
  incubatorName: string;
};

/**
 * The work still to do on settings in the incubators, from `from` to `to`: each candling not yet
 * done, each move to the hatcher not yet made, and each hatch day. Soonest first.
 */
export function hatcheryEvents(
  settings: {
    id: string;
    number: string;
    status: SettingStatus;
    setOn: string;
    hatchOn: string;
    eggsIn: number;
    incubatorName: string;
    candling: unknown;
    transfer: unknown;
  }[],
  from: string,
  to: string,
): HatcheryEvent[] {
  const out: HatcheryEvent[] = [];
  for (const s of settings) {
    if (s.status !== "incubating") continue;
    const add = (task: HatcheryTask, date: string) => {
      if (date >= from && date <= to)
        out.push({ date, task, settingId: s.id, number: s.number, eggs: s.eggsIn, incubatorName: s.incubatorName });
    };
    if (!s.candling) add("candle", addDays(s.setOn, CANDLE_DAY));
    if (!s.transfer) add("transfer", addDays(s.setOn, TRANSFER_DAY));
    add("hatch", s.hatchOn);
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || HATCHERY_TASKS.indexOf(a.task) - HATCHERY_TASKS.indexOf(b.task),
  );
}
