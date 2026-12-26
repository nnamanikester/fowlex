import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { setCheckMargin } from "@/lib/inventory/store-check";

/** How far over the birds' intake a count's feed may go before the store check (`margin`, percent): owners. */
export const PATCH = apiRoute(async (request: Request) => {
  const actor = await requirePermission("inventory.write");
  const { margin } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await setCheckMargin(actor, margin));
});
