import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { readRange } from "@/lib/analytics/period";
import { csvDownload } from "@/lib/csv-stream";
import { today as lagosToday } from "@/lib/dates";
import { sortAsk } from "@/lib/paging";
import { askSupplierFilters, type SupplierRow, supplierList } from "@/lib/suppliers/analytics";
import { supplierCsvHeader, supplierCsvLine } from "@/lib/suppliers/csv";
import { SUPPLIER_SORTS } from "@/lib/suppliers/sorts";

/**
 * Every supplier the list's filters, search and order match (the Suppliers table's Export), as a
 * CSV read a batch at a time: the same `q`, `supply`, `status`, `show`, period and `sort` as the
 * screen. Spending, purchases and what's owed only for those who see money.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("supplier.read");
  const params = new URL(request.url).searchParams;
  const filters = askSupplierFilters(params);
  const sort = sortAsk(params, SUPPLIER_SORTS);
  const today = lagosToday();
  const period = readRange(Object.fromEntries(params), today);
  const money = can(actor.role, "expense.read");
  const read = async (ask: { page: number; size: number }) =>
    (await supplierList(actor.businessId, { period, today, money, filters, ask, sort })).rows;
  return csvDownload({
    filename: "fowlex-suppliers",
    header: supplierCsvHeader(money),
    line: (row: SupplierRow) => supplierCsvLine(row, money),
    read,
  });
});
