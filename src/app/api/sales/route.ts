import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { isISODate } from "@/lib/dates";
import { pageAsk } from "@/lib/paging";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/sales/rules";
import { createOrder, ORDER_CHANNELS, type OrderChannel, pageOrders } from "@/lib/sales/service";

/**
 * A page of sales orders (`?page=&size=`), still to deliver first: one customer's (`?customerId=`),
 * one batch's (`?batchId=`), one farm's (`?farmId=`), by `status`, `channel`, the days the birds
 * went (`from` and `to`, with every order still to deliver), what a new invoice can bill
 * (`billable=1`) and a customer's name or number (`q`).
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("sales.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const one = (name: string) => params.get(name)?.trim() || undefined;
  const status = one("status");
  if (status && !ORDER_STATUSES.includes(status as OrderStatus))
    throw new HttpError(400, "invalid", "Choose a status orders have.", "status");
  const channel = one("channel");
  if (channel && !ORDER_CHANNELS.includes(channel as OrderChannel))
    throw new HttpError(400, "invalid", "Choose how orders came in.", "channel");
  const [from, to] = [one("from"), one("to")];
  if ((from || to) && !(from && to && isISODate(from) && isISODate(to) && from <= to))
    throw new HttpError(400, "invalid", "Choose the days as from and to, from first.", from ? "to" : "from");
  return NextResponse.json(
    await pageOrders(
      actor.businessId,
      {
        customerId: one("customerId"),
        batchId: one("batchId"),
        farmId: one("farmId"),
        status: status as OrderStatus | undefined,
        channel: channel as OrderChannel | undefined,
        period: from && to ? { from, to } : undefined,
        billable: params.get("billable") === "1",
        q: one("q"),
      },
      ask,
    ),
  );
});

/** Books an order; over the customer's limit it needs `confirm: true`. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("sales.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createOrder(actor, body), { status: 201 });
});
