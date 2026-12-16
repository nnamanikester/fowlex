import { NextResponse } from "next/server";

import { businessTimeline } from "@/lib/admin/business-profile";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/** Everything that happened to one business, newest first. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/timeline">) => {
    await requireAdminPermission("businesses.read");
    return NextResponse.json({ events: await businessTimeline((await params).id) });
  },
);
