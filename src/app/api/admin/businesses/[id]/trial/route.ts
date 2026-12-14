import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { extendTrial } from "@/lib/billing/trials";

/** Gives the business more trial: `{ days, reason }` (1 to 90 days more). */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/trial">) => {
    await requireAdminPermission("subscription.change");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return NextResponse.json(await extendTrial((await params).id, body));
  },
);
