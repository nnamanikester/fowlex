import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { rejectExpense } from "@/lib/expenses/service";

/** An owner rejects an expense waiting for approval, with a `reason` (and `decidedAt`, as on approving). */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/expenses/[id]/reject">) => {
  const actor = await requirePermission("expense.approve");
  const { reason, decidedAt } = (await request.json().catch(() => ({}))) as { reason?: unknown; decidedAt?: unknown };
  return NextResponse.json(await rejectExpense(actor, (await context.params).id, reason, decidedAt));
});
