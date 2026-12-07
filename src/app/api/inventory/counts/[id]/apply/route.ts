import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { applyCount } from "@/lib/inventory/counts";

/** Puts the stock right from a count (`version`, and `extras`: where each thing over came from). */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/inventory/counts/[id]/apply">) => {
  const actor = await requirePermission("inventory.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await applyCount(actor, (await context.params).id, body));
});
