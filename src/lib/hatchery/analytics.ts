import "server-only";

import { breederStandard, type HatcheryEvent, hatcheryEvents } from "./rules";
import { listSettings, type SettingView } from "./settings";
import type { PeriodRange } from "@/lib/analytics/period";
import { ageOn } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { BatchModel } from "@/models/batch";
import { WITH_DELETED } from "@/models/plugins/base";

/** One setting's fertility and hatch of fertile against the breeder standard at its flock's age. */
export type AgeRow = {
  settingId: string;
  number: string;
  flockCode: string;
  weeks: number;
  fertility: number | null;
  ofFertile: number | null;
  standardFertility: number;
  standardOfFertile: number;
};

export type HatcheryAnalytics = {
  settings: SettingView[];
  /** Eggs set in the period, and in the one before. */
  eggsSet: number;
  previousEggsSet: number;
  /** Good chicks hatched in the period, and in the one before. */
  chicks: number;
  previousChicks: number;
  /** Chicks hatched over eggs set, and over fertile eggs, for settings hatched in the period. */
  ofSet: number | null;
  previousOfSet: number | null;
  ofFertile: number | null;
  /** Fertile eggs over eggs set, for settings candled in the period. */
  fertility: number | null;
  /** What a good chick cost, across the period's hatches. */
  costPerChickKobo: number | null;
  previousCostPerChickKobo: number | null;
  months: { month: string; chicks: number; costPerChickKobo: number | null }[];
  byAge: AgeRow[];
  /** The work coming up over the next six weeks. */
  events: HatcheryEvent[];
};

const within = (day: string | undefined | null, r: { from: string; to: string }) =>
  !!day && day >= r.from && day <= r.to;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** How the hatches in a range went, weighted by eggs and chicks. */
function hatches(settings: SettingView[], range: { from: string; to: string }) {
  const done = settings.filter((s) => s.hatch && within(s.hatch.on, range));
  const hatched = done.reduce((n, s) => n + s.hatch!.hatched, 0);
  const set = done.reduce((n, s) => n + s.eggs, 0);
  const candled = done.filter((s) => s.candling);
  const fertile = candled.reduce((n, s) => n + s.eggs - s.candling!.clear, 0);
  const good = done.reduce((n, s) => n + s.hatch!.good, 0);
  const costed = done.filter((s) => s.hatch!.costPerChickKobo !== null);
  const costGood = costed.reduce((n, s) => n + s.hatch!.good, 0);
  return {
    good,
    ofSet: pct(hatched, set),
    ofFertile: pct(
      candled.reduce((n, s) => n + s.hatch!.hatched, 0),
      fertile,
    ),
    costPerChickKobo: costGood
      ? Math.round(costed.reduce((n, s) => n + s.hatch!.costPerChickKobo! * s.hatch!.good, 0) / costGood)
      : null,
  };
}

/**
 * The Hatchery page's analytics: eggs set and chicks hatched against the period before, how well
 * they hatched and what each chick cost, month by month; each setting's fertility and hatch of
 * fertile against the breeder standard at its flock's age; and the work coming up.
 */
export async function hatcheryAnalytics(
  farmId: string,
  period: PeriodRange,
  today: string,
): Promise<HatcheryAnalytics> {
  await connectDb();
  const settings = await listSettings(farmId, today);
  const flocks = new Map(
    (
      await BatchModel.find(
        { farmId, _id: { $in: [...new Set(settings.map((s) => s.flockId))] } },
        { placedOn: 1, ageAtPlacementDays: 1 },
      )
        .setOptions(WITH_DELETED)
        .lean()
    ).map((b) => [String(b._id), b]),
  );
  const now = hatches(settings, period);
  const before = hatches(settings, period.previous);
  const candled = settings.filter((s) => s.candling && within(s.candling.on, period));

  const byAge = settings
    .filter((s) => (s.candling || s.hatch) && within(s.setOn, period) && flocks.has(s.flockId))
    .map((s) => {
      const flock = flocks.get(s.flockId)!;
      const weeks = Math.floor(
        ageOn({ placedOn: flock.placedOn, ageAtPlacementDays: flock.ageAtPlacementDays ?? 0 }, s.setOn) / 7,
      );
      const standard = breederStandard(weeks);
      return {
        settingId: s.id,
        number: s.number,
        flockCode: s.flockCode,
        weeks,
        fertility: s.fertility,
        ofFertile: s.hatch?.ofFertile ?? null,
        standardFertility: standard.fertility,
        standardOfFertile: standard.ofFertile,
      };
    })
    .sort((a, b) => a.weeks - b.weeks || a.number.localeCompare(b.number));

  return {
    settings,
    eggsSet: settings.filter((s) => within(s.setOn, period)).reduce((n, s) => n + s.eggs, 0),
    previousEggsSet: settings.filter((s) => within(s.setOn, period.previous)).reduce((n, s) => n + s.eggs, 0),
    chicks: now.good,
    previousChicks: before.good,
    ofSet: now.ofSet,
    previousOfSet: before.ofSet,
    ofFertile: now.ofFertile,
    fertility: pct(
      candled.reduce((n, s) => n + s.eggs - s.candling!.clear, 0),
      candled.reduce((n, s) => n + s.eggs, 0),
    ),
    costPerChickKobo: now.costPerChickKobo,
    previousCostPerChickKobo: before.costPerChickKobo,
    months: period.months.map((month) => {
      const m = hatches(settings, { from: `${month}-01`, to: `${month}-31` });
      return { month, chicks: m.good, costPerChickKobo: m.costPerChickKobo };
    }),
    byAge,
    events: hatcheryEvents(settings, today, addDays(today, 42)),
  };
}
