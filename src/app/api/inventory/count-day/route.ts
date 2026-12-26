import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { setCountDay } from "@/lib/inventory/counts";

/** The weekday (`day`, 0 Sunday) the farm's phone reminder asks for the store count. */
export const PATCH = apiRoute(async (request: Request) => {
  const actor = await requirePermission("inventory.write");
  const { day } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await setCountDay(actor, day));
});
