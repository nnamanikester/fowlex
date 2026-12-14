import "server-only";

import { costSheetsIn, COST_KINDS, type CostKind } from "@/lib/finance/batch-costs";
import { monthBounds, monthOverhead } from "@/lib/finance/overhead";
import type { Scope } from "@/lib/finance/scope";

export type CostMonth = { month: string; sharedKobo: number } & Record<CostKind, number>;

/**
 * Where each month's money went: the batches' direct costs by kind (chicks, feed, drugs and
 * vaccines, labour, the rest) and the farm's shared costs. They add up to the month's costs in
 * its profit and loss. A month still running counts up to `today`.
 */
export async function costsByKind(scope: Scope, months: string[], today: string): Promise<CostMonth[]> {
  return Promise.all(
    months.map(async (month) => {
      const bounds = monthBounds(month);
      const [sheets, overhead] = await Promise.all([
        costSheetsIn(scope, { from: bounds.from, to: bounds.to < today ? bounds.to : today }),
        monthOverhead(scope, month, today),
      ]);
      const row = { month, sharedKobo: overhead.totalKobo } as CostMonth;
      for (const kind of COST_KINDS) row[kind] = [...sheets.values()].reduce((n, s) => n + s.byKind[kind], 0);
      return row;
    }),
  );
}
