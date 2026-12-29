import { CustomersBoard } from "./customers-board";
import { readView } from "@/components/analytics";
import { readRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { customerAnalytics, customerListOf, customerSums, pageCustomerRows } from "@/lib/customers/analytics";
import { loadSettings } from "@/lib/page-data";
import { pageParam } from "@/lib/paging";

/** Customers a page of the list. */
const CUSTOMERS_PAGE = 50;

/** The customers board (a part, 17.6): the analytics and the list with its totals. */
export async function CustomersPart({
  user,
  today,
  query,
}: {
  user: CurrentUser;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const period = readRange(query, today);
  // The list's filters and order, in the address: active customers unless `status=all` or `archived`.
  const filters = customerListOf(query);
  const [data, page, sums, settings] = await Promise.all([
    customerAnalytics(user.businessId, period, today),
    pageCustomerRows(user.businessId, filters, { page: pageParam(query.page), size: CUSTOMERS_PAGE }, period, today),
    // The totals row: every customer the filters match, not the page.
    customerSums(user.businessId, filters, period, today),
    loadSettings(user.businessId),
  ]);
  return (
    <CustomersBoard
      data={data}
      list={{ ...page, sums }}
      period={period}
      view={readView(query.view)}
      query={query}
      defaultTermsDays={settings.paymentTermsDays}
      canWrite={can(user.role, "customer.write")}
      seesMoney={can(user.role, "invoice.read")}
    />
  );
}
