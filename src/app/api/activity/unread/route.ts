import { NextResponse } from "next/server";

import { unreadCount } from "@/lib/activity/service";
import { apiRoute, requirePermission } from "@/lib/auth/guard";

/** How many actions by others are new: the number on the bell. Cheap, asked every half minute. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("activity.watch");
  return NextResponse.json({ count: await unreadCount(actor) }, { headers: { "Cache-Control": "no-store" } });
});
