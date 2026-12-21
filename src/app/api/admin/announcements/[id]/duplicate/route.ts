import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { duplicateMessage } from "@/lib/messages/service";

/** A copy of a message as a new draft, audited. */
export const POST = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/announcements/[id]/duplicate">) => {
    await requireAdminPermission("messages.send");
    return NextResponse.json({ message: await duplicateMessage((await params).id) }, { status: 201 });
  },
);
