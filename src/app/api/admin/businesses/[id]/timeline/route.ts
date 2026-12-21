import { NextResponse } from "next/server";

import { businessTimeline } from "@/lib/admin/business-profile";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { pageAsk } from "@/lib/paging";

/** A page of everything that happened to one business, newest first, with the total. */
export const GET = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/timeline">) => {
    await requireAdminPermission("businesses.read");
    const ask = pageAsk(new URL(request.url).searchParams);
    return NextResponse.json(await businessTimeline((await params).id, ask));
  },
);
