import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { attachToExpense } from "@/lib/expenses/attach";

/** Attaches `quantity` of `itemId` to the expense with no price: its amount is shared by usual prices. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/expenses/[id]/attach">) => {
  const actor = await requirePermission("expense.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await attachToExpense(actor, (await context.params).id, body));
});
