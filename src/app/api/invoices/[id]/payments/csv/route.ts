import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { csvDownload } from "@/lib/csv-stream";
import { getInvoice } from "@/lib/invoices/service";
import { sortAsk } from "@/lib/paging";
import { PAYMENT_METHOD_LABELS } from "@/lib/payments/rules";
import { PAYMENT_SORTS, paymentRows, type PaymentView } from "@/lib/payments/service";

/** Every payment on an invoice as a CSV, newest first or in `?sort=&dir=`, read a batch at a time. */
export const GET = apiRoute(async (request: Request, context: RouteContext<"/api/invoices/[id]/payments/csv">) => {
  const actor = await requirePermission("invoice.read");
  const sort = sortAsk(new URL(request.url).searchParams, PAYMENT_SORTS);
  const invoice = await getInvoice(actor.businessId, (await context.params).id);
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here.");
  return csvDownload({
    filename: `fowlex-payments-${invoice.number}`,
    header: ["Date", "Amount", "Method", "Reference", "Notes"],
    line: (p: PaymentView) => [p.date, p.amountKobo / 100, PAYMENT_METHOD_LABELS[p.method], p.reference, p.notes],
    read: (ask) => paymentRows(actor.businessId, invoice.id, ask, sort),
  });
});
