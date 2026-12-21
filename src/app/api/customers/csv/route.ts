import { readRange } from "@/lib/analytics/period";
import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { customerListOf, type CustomerRow, pageCustomerRows } from "@/lib/customers/analytics";
import { CUSTOMER_SORTS, CUSTOMER_TYPE_LABELS } from "@/lib/customers/rules";
import { csvDownload } from "@/lib/csv-stream";
import { today } from "@/lib/dates";
import { sortAsk } from "@/lib/paging";

/**
 * The customer list as a CSV file: every customer the Customers screen's filters, search and order
 * match (its own address: `?status=&type=&show=&q=&sort=&dir=` and the period), with what each
 * bought in the period and owes now, read a batch at a time.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("customer.read");
  const params = new URL(request.url).searchParams;
  // The order is checked (400 on one the list can't sort by); the filters are the screen's.
  const sort = sortAsk(params, CUSTOMER_SORTS);
  const query = Object.fromEntries(params);
  const on = today();
  const period = readRange(query, on);
  const filters = { ...customerListOf(query), sort };
  return csvDownload({
    filename: "fowlex-customers",
    header: [
      "Customer",
      "Kind",
      "Phone",
      "Terms (days)",
      "Bought",
      "Orders",
      "Average order",
      "Days to pay",
      "Owes",
      "Last order",
    ],
    line: (r: CustomerRow) => [
      r.name,
      CUSTOMER_TYPE_LABELS[r.type],
      r.phone,
      r.termsDays,
      r.boughtKobo / 100,
      r.orders,
      r.averageOrderKobo === null ? null : r.averageOrderKobo / 100,
      r.daysToPay,
      r.owesKobo / 100,
      r.lastOrder,
    ],
    read: async (ask) => (await pageCustomerRows(actor.businessId, filters, ask, period, on)).rows,
  });
});
