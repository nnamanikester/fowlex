import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { pagePayments, recordPayment } from "@/lib/payments/service";

/** A page of the payments on an invoice, newest first, with the total. */
export const GET = apiRoute(async (request: Request, context: RouteContext<"/api/invoices/[id]/payments">) => {
  const actor = await requirePermission("invoice.read");
  const ask = pageAsk(new URL(request.url).searchParams);
  return NextResponse.json(await pagePayments(actor.businessId, (await context.params).id, ask));
});

/** Records money the customer paid on it. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/invoices/[id]/payments">) => {
  const actor = await requirePermission("payment.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await recordPayment(actor, (await context.params).id, body), { status: 201 });
});
