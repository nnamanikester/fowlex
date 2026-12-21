import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { readRange } from "@/lib/analytics/period";
import { csvDownload } from "@/lib/csv-stream";
import { INVOICE_STATUS_LABELS } from "@/lib/invoices/rules";
import { INVOICE_SORTS, invoiceBatches, isInvoiceShow, type InvoiceView } from "@/lib/invoices/service";
import { today as lagosToday } from "@/lib/dates";
import { sortAsk } from "@/lib/paging";

const live = (i: InvoiceView) => i.status !== "paid" && i.status !== "void";

/**
 * Every invoice the Invoices table's filters, search and order match, as a CSV: the screen's own
 * address (`?show=&farm=&q=&period=` or `&from=&to=`, `&sort=&dir=`, or `?customerId=`), not
 * just the page shown. Read a batch at a time, so a big list never sits in memory.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("invoice.read");
  const params = new URL(request.url).searchParams;
  const sort = sortAsk(params, INVOICE_SORTS);
  const one = (name: string) => params.get(name)?.trim() || undefined;
  const today = lagosToday();
  const period = readRange(params, today);
  const show = one("show");
  const read = await invoiceBatches(
    actor.businessId,
    {
      customerId: one("customerId"),
      show: isInvoiceShow(show) ? show : undefined,
      farmId: one("farm") ?? one("farmId"),
      q: one("q"),
      from: period.from,
      to: period.to,
      sort,
    },
    today,
  );
  return csvDownload({
    filename: "fowlex-invoices",
    header: ["Customer", "Number", "Issued", "Due", "Total", "Paid", "To pay", "Status"],
    line: (i: InvoiceView) => [
      i.customerName,
      i.number,
      i.issueDate,
      i.dueDate,
      i.totalKobo / 100,
      i.paidKobo / 100,
      live(i) ? i.balanceKobo / 100 : 0,
      INVOICE_STATUS_LABELS[i.status],
    ],
    read,
  });
});
