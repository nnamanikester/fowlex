import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { recordTransfer } from "@/lib/hatchery/settings";

/** Records a setting's move to the hatcher on day 18, and its late dead. */
export const POST = apiRoute(
  async (request: Request, context: RouteContext<"/api/hatchery/settings/[id]/transfer">) => {
    const actor = await requirePermission("log.write");
    const { version, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await recordTransfer(actor, (await context.params).id, body, version));
  },
);
