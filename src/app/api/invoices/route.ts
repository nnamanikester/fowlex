import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { isISODate } from "@/lib/dates";
import { createInvoice, isInvoiceShow, pageInvoices } from "@/lib/invoices/service";
import { pageAsk } from "@/lib/paging";

/**
 * A page of invoices, newest first, with the total and sums of all that match: one customer's
 * (`?customerId=`), by `?show=` (unpaid, overdue, paid, draft, void), one farm's (`?farmId=`),
 * matching `?q=` (customer or number), the period `?from=&to=` with every one still to be paid.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("invoice.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const one = (name: string) => params.get(name)?.trim() || undefined;
  const show = one("show");
  const day = (name: string) => {
    const d = one(name);
    return d && isISODate(d) ? d : undefined;
  };
  return NextResponse.json(
    await pageInvoices(
      actor.businessId,
      {
        customerId: one("customerId"),
        show: isInvoiceShow(show) ? show : undefined,
        farmId: one("farmId"),
        q: one("q"),
        from: day("from"),
        to: day("to"),
      },
      ask,
    ),
  );
});

/** Bills a customer for delivered orders (`orderIds`), as a draft. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("invoice.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createInvoice(actor, body), { status: 201 });
});
