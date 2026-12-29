import { SuppliersBoard } from "./suppliers-board";
import { readView } from "@/components/analytics";
import { readRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { pageOfQuery, sortParam } from "@/lib/paging";
import { readSupplierFilters, supplierAnalytics, supplierList } from "@/lib/suppliers/analytics";
import { countSuppliers } from "@/lib/suppliers/service";
import { SUPPLIER_SORTS } from "@/lib/suppliers/sorts";

/** The suppliers board (a part, 17.5): the analytics or the list, as the address asks. */
export async function SuppliersPart({
  user,
  today,
  query,
}: {
  user: CurrentUser;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const period = readRange(query, today);
  const money = can(user.role, "expense.read");
  const view = money ? readView(query.view) : "list";
  const filters = readSupplierFilters(query);
  // Without the money, the list of suppliers alone: no spending leaves the server.
  const [analytics, list, count] = await Promise.all([
    money && view === "analytics" ? supplierAnalytics(user.businessId, period, today) : null,
    view === "list"
      ? supplierList(user.businessId, {
          period,
          today,
          money,
          filters,
          ask: pageOfQuery(query),
          sort: sortParam(query.sort, query.dir, SUPPLIER_SORTS),
        })
      : null,
    countSuppliers(user.businessId),
  ]);
  return (
    <SuppliersBoard
      analytics={analytics}
      list={list}
      count={count}
      filters={filters}
      period={period}
      view={view}
      query={query}
      canWrite={can(user.role, "supplier.write")}
      money={money}
    />
  );
}
