import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { recordCandling } from "@/lib/hatchery/settings";

/** Records a setting's first candling: clears and early dead out, fertility in. */
export const POST = apiRoute(
  async (request: Request, context: RouteContext<"/api/hatchery/settings/[id]/candling">) => {
    const actor = await requirePermission("log.write");
    await requireFeature("hatchery");
    const { version, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await recordCandling(actor, (await context.params).id, body, version));
  },
);
