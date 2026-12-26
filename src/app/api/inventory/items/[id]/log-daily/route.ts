import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { setLogDaily } from "@/lib/inventory/items";

/** Counts an item (`{ logDaily: false }`) or logs it every day in the daily log (`true`). */
export const PATCH = apiRoute(
  async (request: Request, context: RouteContext<"/api/inventory/items/[id]/log-daily">) => {
    const actor = await requirePermission("inventory.write");
    const { logDaily } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await setLogDaily(actor, (await context.params).id, logDaily));
  },
);
