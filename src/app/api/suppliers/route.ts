import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { SUPPLIES, type Supply } from "@/lib/suppliers/rules";
import { createSupplier, pageSuppliers } from "@/lib/suppliers/service";

const STATUSES = ["active", "archived", "all"] as const;
type Status = (typeof STATUSES)[number];

/**
 * A page of the farm's suppliers, A to Z (`?page=`, `?size=`): matching `q` (name, contact or what
 * they supply), `supply`, and `status` (active, the default; archived; or all).
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("supplier.read");
  const p = new URL(request.url).searchParams;
  const ask = pageAsk(p);
  const supply = p.get("supply") || undefined;
  if (supply && !SUPPLIES.includes(supply as Supply))
    throw new HttpError(400, "invalid", "Choose something suppliers supply.", "supply");
  const status = p.get("status") || "active";
  if (!STATUSES.includes(status as Status))
    throw new HttpError(400, "invalid", "Choose active, archived or all.", "status");
  return NextResponse.json(
    await pageSuppliers(actor.businessId, { q: p.get("q") ?? "", supply, status: status as Status }, ask),
  );
});

/** Adds a supplier; a bank account is checked with the bank first. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("supplier.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createSupplier(actor, body), { status: 201 });
});
