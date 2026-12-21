import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { CUSTOMER_SORTS, CUSTOMER_TYPES, type CustomerType } from "@/lib/customers/rules";
import { createCustomer, pageCustomers } from "@/lib/customers/service";
import { pageAsk, sortAsk } from "@/lib/paging";

/**
 * A page of the farm's customers (`?page=&size=`), the walk-in account first then A to Z, with
 * the total: `?status=active|archived`, `?type=` and `?q=` (name, contact or phone) filter it,
 * and `?sort=` one of `CUSTOMER_SORTS` with `?dir=asc|desc` orders it.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("customer.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const sort = sortAsk(params, CUSTOMER_SORTS);
  const status = params.get("status") || undefined;
  if (status && status !== "active" && status !== "archived")
    throw new HttpError(400, "invalid", "Ask for active or archived customers.", "status");
  const type = params.get("type") || undefined;
  if (type && !CUSTOMER_TYPES.includes(type as CustomerType))
    throw new HttpError(400, "invalid", "Ask for a kind of customer there is.", "type");
  return NextResponse.json(
    await pageCustomers(
      actor.businessId,
      {
        status: status as "active" | "archived" | undefined,
        type: type as CustomerType | undefined,
        q: params.get("q") ?? undefined,
        sort,
      },
      ask,
    ),
  );
});

/** Adds a customer. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("customer.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createCustomer(actor, body), { status: 201 });
});
