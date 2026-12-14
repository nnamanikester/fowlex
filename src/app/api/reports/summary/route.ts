import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { today } from "@/lib/dates";
import { moneyScopeOf } from "@/lib/farms/service";
import { monthPnl } from "@/lib/finance/pnl";

/**
 * This month's profit and loss so far, as invoiced: the headline numbers, of the farm in view or
 * the whole business (`farmId` null) when every farm is.
 */
export const GET = apiRoute(async () => {
  const user = await requirePermission("finance.read");
  const day = today();
  const scope = await moneyScopeOf(user);
  const month = await monthPnl(scope, day.slice(0, 7), "accrual", day);
  return NextResponse.json({
    farmId: scope.farmId,
    month: month.month,
    revenueKobo: month.incomeKobo,
    expensesKobo: month.costKobo,
    profitKobo: month.profitKobo,
    marginPct: month.marginPct,
  });
});
