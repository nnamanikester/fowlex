import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { deleteExpense, getExpense, updateExpense } from "@/lib/expenses/service";

/** One expense, as it is now. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/expenses/[id]">) => {
  const actor = await requirePermission("expense.read");
  const expense = await getExpense(actor.businessId, (await context.params).id);
  if (!expense) throw new HttpError(404, "not_found", "That expense isn't here any more.");
  return NextResponse.json(expense);
});

/** Changes an expense's notes, receipt, batch or payee name; carries the `version` loaded. */
export const PATCH = apiRoute(async (request: Request, context: RouteContext<"/api/expenses/[id]">) => {
  const actor = await requirePermission("expense.write");
  const { version, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await updateExpense(actor, (await context.params).id, body, version));
});

/** Removes an expense and the stock it brought in. */
export const DELETE = apiRoute(async (_request: Request, context: RouteContext<"/api/expenses/[id]">) => {
  const actor = await requirePermission("expense.write");
  await deleteExpense(actor, (await context.params).id);
  return new Response(null, { status: 204 });
});
