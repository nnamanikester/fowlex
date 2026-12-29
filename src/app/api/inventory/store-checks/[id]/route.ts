import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { decideStoreCheck } from "@/lib/inventory/store-check";

/** An owner's answer to a store check: `decision` "share" or "lost" (with a `note`), and the `version` seen. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/inventory/store-checks/[id]">) => {
  const actor = await requirePermission("inventory.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json({ open: await decideStoreCheck(actor, (await context.params).id, body) });
});
