import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk, sortAsk } from "@/lib/paging";
import { PAYMENT_SORTS, pagePayments, recordPayment } from "@/lib/payments/service";

/** A page of the payments on an invoice, newest first or `?sort=date|amount|method&dir=`, with the total. */
export const GET = apiRoute(async (request: Request, context: RouteContext<"/api/invoices/[id]/payments">) => {
  const actor = await requirePermission("invoice.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const sort = sortAsk(params, PAYMENT_SORTS);
  return NextResponse.json(await pagePayments(actor.businessId, (await context.params).id, ask, sort));
});

/** Records money the customer paid on it. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/invoices/[id]/payments">) => {
  const actor = await requirePermission("payment.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await recordPayment(actor, (await context.params).id, body), { status: 201 });
});
