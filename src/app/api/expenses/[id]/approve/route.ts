import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { approveExpense } from "@/lib/expenses/service";

/** An owner approves an expense waiting for approval; `decidedAt`, when it was decided on a phone with no signal. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/expenses/[id]/approve">) => {
  const actor = await requirePermission("expense.approve");
  const { decidedAt } = (await request.json().catch(() => ({}))) as { decidedAt?: unknown };
  return NextResponse.json(await approveExpense(actor, (await context.params).id, decidedAt));
});
