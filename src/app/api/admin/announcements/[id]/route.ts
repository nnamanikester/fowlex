import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { endAnnouncement } from "@/lib/messages/service";

/** Takes a message down now (`{ end: true }`): it shows no more. Audited. */
export const PATCH = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/announcements/[id]">) => {
    await requireAdminPermission("messages.send");
    return NextResponse.json({ announcement: await endAnnouncement((await params).id) });
  },
);
