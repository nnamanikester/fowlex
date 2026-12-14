import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { moveStock } from "@/lib/inventory/transfers";

/** Moves stock from the farm in view to another farm of the business. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("inventory.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await moveStock(actor, body), { status: 201 });
});
