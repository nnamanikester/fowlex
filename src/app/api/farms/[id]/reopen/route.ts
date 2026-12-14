import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { reopenFarm } from "@/lib/farms/manage";

/** Opens a closed farm again (owners). */
export const POST = apiRoute(async (_request: Request, context: RouteContext<"/api/farms/[id]/reopen">) => {
  const actor = await requirePermission("settings.manage");
  return NextResponse.json(await reopenFarm(actor, (await context.params).id));
});
