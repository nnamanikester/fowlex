import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { attachableExpenses } from "@/lib/expenses/attach";

/**
 * The expenses stock used but never bought can be attached to (Record the purchase → "I already
 * recorded it"): the farm's own or shared ones of the last 90 days, newest first, at most 100.
 */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("expense.write");
  return NextResponse.json(await attachableExpenses(actor));
});
