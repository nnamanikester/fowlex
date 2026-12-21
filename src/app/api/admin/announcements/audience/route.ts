import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { audienceCount } from "@/lib/messages/service";
import { bodyOf } from "@/lib/request-body";

/** How many businesses and people an audience reaches now: `{ kind, planKeys?, states?, businessIds?, people }`. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("messages.send");
  return NextResponse.json(await audienceCount(await bodyOf(request)));
});
