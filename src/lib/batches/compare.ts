import "server-only";

import { batchKpis, withCountedFeed } from "./kpis";
import { listBatches } from "./service";
import { type BatchLine, moneyLine } from "./together";
import { today as lagosToday } from "@/lib/dates";
import { batchesPnl } from "@/lib/finance/pnl";
import type { FarmScope } from "@/lib/finance/scope";
import { countedFeed } from "@/lib/inventory/batch-feed";
import { listLogs } from "@/lib/logs/service";

/**
 * Every batch placed on the farm (not ones only booked), newest first, with its birds, health,
 * growth and, for those who see money, what it cost and sold for: the same numbers as each batch's
 * own page and the profit-by-batch report.
 */
export async function batchLines(
  farm: FarmScope,
  { money }: { money: boolean },
  today = lagosToday(),
): Promise<BatchLine[]> {
  const { farmId } = farm;
  const batches = (await listBatches(farmId, today)).filter((b) => b.phase !== "planned");
  if (!batches.length) return [];
  const [logs, pnl, feed] = await Promise.all([
    Promise.all(batches.map((b) => listLogs(farmId, b.id))),
    money ? batchesPnl(farm, "accrual", today) : Promise.resolve([]),
    // What the counts say each ate, when the farm counts its feed (Phase 14.4).
    countedFeed(
      farmId,
      batches.map((b) => b.id),
      today,
    ),
  ]);
  const byBatch = new Map(pnl.map((p) => [p.batchId, p]));
  return batches.map((b, i) => {
    const kpis = batchKpis(b, withCountedFeed(logs[i], feed.get(b.id)));
    const lost = b.totals.deaths + b.totals.culls;
    const weightGrams = b.totals.lastWeight?.grams ?? null;
    const p = byBatch.get(b.id);
    return {
      id: b.id,
      code: b.code,
      houseName: b.houseName,
      phase: b.phase,
      placedOn: b.placedOn,
      ageDays: b.ageDays,
      placed: b.placed,
      liveBirds: b.liveBirds,
      lost,
      sick: b.totals.sick,
      diedPct: b.placed > 0 ? Math.round((lost / b.placed) * 1000) / 10 : null,
      fcr: kpis.fcr,
      weightGrams,
      targetWeightGrams: b.targetWeightGrams,
      money:
        money && p
          ? moneyLine({ placed: b.placed, liveBirds: b.liveBirds, weightGrams }, p.costKobo, p.incomeKobo)
          : null,
    };
  });
}
