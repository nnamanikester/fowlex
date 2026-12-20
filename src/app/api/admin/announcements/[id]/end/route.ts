import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { takeDown } from "@/lib/messages/service";
import { bodyOf } from "@/lib/request-body";

/** Takes a live or scheduled message down now: `{ reason }`, audited. */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/announcements/[id]/end">) => {
    await requireAdminPermission("messages.send");
    return NextResponse.json({ message: await takeDown((await params).id, await bodyOf(request)) });
  },
);
