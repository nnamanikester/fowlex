import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { closeFarm } from "@/lib/farms/manage";

/** Closes a farm with no birds left on it (owners). Its history stays. */
export const POST = apiRoute(async (_request: Request, context: RouteContext<"/api/farms/[id]/close">) => {
  const actor = await requirePermission("settings.manage");
  return NextResponse.json(await closeFarm(actor, (await context.params).id));
});
