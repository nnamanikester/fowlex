import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { updateFarm } from "@/lib/farms/manage";

/** Saves a farm's name, state and address (owners). */
export const PATCH = apiRoute(async (request: Request, context: RouteContext<"/api/farms/[id]">) => {
  const actor = await requirePermission("settings.manage");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await updateFarm(actor, (await context.params).id, body));
});
