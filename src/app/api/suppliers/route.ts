import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk, sortAsk } from "@/lib/paging";
import { askSupplierFilters } from "@/lib/suppliers/analytics";
import { createSupplier, pageSuppliers } from "@/lib/suppliers/service";
import { SUPPLIER_SORTS } from "@/lib/suppliers/sorts";

/**
 * A page of the farm's suppliers, A to Z (`?page=`, `?size=`): matching `q` (name, contact or what
 * they supply), `supply`, and `status` (active, the default; archived; or all); `sort=name&dir=`
 * orders the whole list.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("supplier.read");
  const p = new URL(request.url).searchParams;
  const ask = pageAsk(p);
  const { q, supply, status } = askSupplierFilters(p);
  const sort = sortAsk(p, SUPPLIER_SORTS);
  return NextResponse.json(await pageSuppliers(actor.businessId, { q, supply, status }, ask, { sort }));
});

/** Adds a supplier; a bank account is checked with the bank first. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("supplier.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createSupplier(actor, body), { status: 201 });
});
