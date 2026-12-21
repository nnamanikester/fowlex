import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { isISODate } from "@/lib/dates";
import { createExpense, EXPENSE_SHOWS, type ExpenseShow, pageExpenses } from "@/lib/expenses/service";
import { EXPENSE_SORTS } from "@/lib/expenses/rules";
import { pageAsk, sortAsk } from "@/lib/paging";

/**
 * A page of the business's expenses, newest first or by `sort` (date, number, amount, paidOn) and
 * `dir` (`?page=&size=`), with what all that match come to: `from`/`to` days, `show` (owed, paid,
 * waiting, approved), `category`, `batch` (an id or "shared"), `farm` (an id or "shared"),
 * `supplierId`, and `q` words.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const sort = sortAsk(params, EXPENSE_SORTS);
  const get = (name: string) => params.get(name)?.trim() || undefined;
  for (const name of ["from", "to"])
    if (get(name) && !isISODate(get(name)!)) throw new HttpError(400, "invalid", "Use a date like 2026-12-01.", name);
  const show = get("show");
  if (show && !EXPENSE_SHOWS.includes(show as ExpenseShow))
    throw new HttpError(400, "invalid", `Show one of: ${EXPENSE_SHOWS.join(", ")}.`, "show");
  return NextResponse.json(
    await pageExpenses(
      actor.businessId,
      {
        from: get("from"),
        to: get("to"),
        show: show as ExpenseShow | undefined,
        category: get("category"),
        batch: get("batch"),
        farm: get("farm"),
        supplierId: get("supplierId"),
        q: get("q"),
        sort,
      },
      ask,
    ),
  );
});

/** Records an expense or a purchase of stock. A resent one (same `requestId`) returns 200. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.write");
  const { requestId, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { expense, created } = await createExpense(actor, body, {
    requestId: typeof requestId === "string" ? requestId : undefined,
  });
  return NextResponse.json(expense, { status: created ? 201 : 200 });
});
