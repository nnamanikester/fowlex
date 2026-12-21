import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { readRange } from "@/lib/analytics/period";
import { csvDownload } from "@/lib/csv-stream";
import { today as lagosToday } from "@/lib/dates";
import { EXPENSE_SORTS } from "@/lib/expenses/rules";
import { EXPENSE_SHOWS, type ExpenseShow, expenseCsvColumns, pageExpenses } from "@/lib/expenses/service";
import { sortAsk } from "@/lib/paging";

/**
 * Every expense the Expenses list's address matches, as a CSV: its period (`period`, or `from` and
 * `to` when custom), `show`, `category`, `inBatch`, `farm`, `q` and order (`sort`, `dir`), not just
 * the page on screen. Read a batch at a time, so a long list never sits in memory.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.read");
  const params = new URL(request.url).searchParams;
  const get = (name: string) => params.get(name)?.trim() || undefined;
  const sort = sortAsk(params, EXPENSE_SORTS);
  const show = get("show");
  if (show && !EXPENSE_SHOWS.includes(show as ExpenseShow))
    throw new HttpError(400, "invalid", `Show one of: ${EXPENSE_SHOWS.join(", ")}.`, "show");
  const today = lagosToday();
  const period = readRange(Object.fromEntries(params), today);
  const filters = {
    from: period.from,
    to: period.to,
    show: show as ExpenseShow | undefined,
    category: get("category"),
    batch: get("inBatch"),
    farm: get("farm"),
    q: get("q"),
    sort,
  };
  const { header, line } = await expenseCsvColumns(actor.businessId);
  return csvDownload({
    filename: `fowlex-expenses-${today}`,
    header,
    line,
    read: async (ask) => (await pageExpenses(actor.businessId, filters, ask)).rows,
  });
});
