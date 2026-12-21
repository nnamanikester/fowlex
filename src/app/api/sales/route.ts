import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { apiOrdersAsked } from "@/lib/sales/asked";
import { createOrder, pageOrders } from "@/lib/sales/service";

/**
 * A page of sales orders (`?page=&size=`), still to deliver first, or in the order asked
 * (`?sort=number|date|total|status&dir=asc|desc`): one customer's (`?customerId=`), one batch's
 * (`?batchId=`), one farm's (`?farmId=`), by `status`, `channel`, the days the birds went (`from`
 * and `to`, with every order still to deliver), what a new invoice can bill (`billable=1`) and a
 * customer's name or number (`q`).
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("sales.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const { filters, sort } = apiOrdersAsked(params);
  return NextResponse.json(await pageOrders(actor.businessId, filters, ask, sort));
});

/** Books an order; over the customer's limit it needs `confirm: true`. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("sales.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createOrder(actor, body), { status: 201 });
});
