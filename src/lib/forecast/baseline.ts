import "server-only";

import { BAG_KG, type PlanInput } from "./planner";
import { feedKoboPerKg, projectionPrice, sharedKoboPerDay } from "./projections";
import { TYPICAL_FCR } from "./batch-projection";
import { placedCount } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { costSheets } from "@/lib/finance/batch-costs";
import { farmsOf, type Scope } from "@/lib/finance/scope";
import { logTotals } from "@/lib/logs/service";
import { BatchModel } from "@/models/batch";

/** Where a starting number came from: the farm's own records, or a typical broiler farm's. */
export type Source = "farm" | "typical";

export type Baseline = { input: PlanInput; sources: Record<keyof PlanInput, Source> };

/** A typical Nigerian broiler farm, for anything the farm hasn't recorded yet. */
export const TYPICAL: PlanInput = {
  chicksPerBatch: 1000,
  chickKobo: 85_000,
  feedBagKobo: 1_800_000,
  deathPct: 5,
  priceKoboPerKg: 300_000,
  weightGrams: 2200,
  fcr: TYPICAL_FCR,
  batchesPerMonth: 1,
  otherKoboPerChick: 30_000,
  sharedKoboPerMonth: 0,
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * The planner's starting point: the farm as it is. Its last three batches' size, chick price and
 * target weight; its closed batches' death rate and drug, labour and other costs a chick; batches
 * placed a month over the last six; the feed price and the price birds sell at now; and its shared
 * costs a month. A typical farm's number for anything not recorded yet. One farm's (its batches,
 * its feed, its share of shared costs) or the whole business's; selling prices are the business's.
 */
export async function plannerBaseline(scope: Scope, today: string): Promise<Baseline> {
  await connectDb();
  const { businessId } = scope;
  const farms = await farmsOf(scope);
  const batches = await BatchModel.find({ farmId: { $in: farms }, pickedUp: { $ne: false }, placedOn: { $lte: today } })
    .sort({ placedOn: -1 })
    .lean();
  const recent = batches.slice(0, 3);
  const closed = batches.filter((b) => b.status === "closed").slice(0, 6);
  const ids = closed.map((b) => String(b._id));
  const [totals, sheets, feed, price, shared] = await Promise.all([
    logTotals(farms, ids),
    costSheets(scope, ids),
    feedKoboPerKg(scope, today),
    projectionPrice(businessId, today),
    sharedKoboPerDay(scope, today),
  ]);
  const placed = (b: (typeof batches)[number]) => placedCount(b);
  const lastSix = batches.filter((b) => b.placedOn > addDays(today, -183)).length;
  const weightGrams = recent.length ? Math.round(mean(recent.map((b) => b.targetWeightGrams))) : TYPICAL.weightGrams;

  const farm: Partial<PlanInput> = {};
  if (recent.length) {
    farm.chicksPerBatch = Math.round(mean(recent.map(placed)));
    farm.chickKobo = Math.round(mean(recent.map((b) => b.pricePerChickKobo)));
    farm.weightGrams = weightGrams;
  }
  if (closed.length) {
    farm.deathPct =
      Math.round(
        mean(
          closed.map((b) => {
            const t = totals.get(String(b._id));
            return (((t?.deaths ?? 0) + (t?.culls ?? 0)) / placed(b)) * 100;
          }),
        ) * 10,
      ) / 10;
    farm.otherKoboPerChick = Math.round(
      mean(
        closed.map((b) => {
          const k = sheets.get(String(b._id))!.byKind;
          return (k.medication + k.labour + k.other) / placed(b);
        }),
      ),
    );
  }
  if (lastSix) farm.batchesPerMonth = Math.max(0.5, Math.round((lastSix / 6) * 2) / 2);
  if (feed !== null) farm.feedBagKobo = feed * BAG_KG;
  if (price)
    farm.priceKoboPerKg =
      price.pricing === "perKg" ? price.priceKobo : Math.round(price.priceKobo / (weightGrams / 1000));
  if (shared) farm.sharedKoboPerMonth = Math.round(shared * 30);

  const input = { ...TYPICAL, ...farm };
  const sources = Object.fromEntries(
    (Object.keys(TYPICAL) as (keyof PlanInput)[]).map((k) => [k, k in farm ? "farm" : "typical"]),
  ) as Record<keyof PlanInput, Source>;
  return { input, sources };
}
