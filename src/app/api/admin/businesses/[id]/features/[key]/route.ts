import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { removeOverride } from "@/lib/plans/overrides";

/** Takes an override off the business, with `{ reason }`: it's back to what its plan says. */
export const DELETE = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/features/[key]">) => {
    await requireAdminPermission("features.override");
    const { id, key } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    await removeOverride(id, key, body.reason);
    return new NextResponse(null, { status: 204 });
  },
);
