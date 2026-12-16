import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { dismissNotice } from "@/lib/messages/service";

/** Puts one of Fowlex's messages away for this person, in every business they're in. */
export const POST = apiRoute(async (_request: Request, { params }: RouteContext<"/api/announcements/[id]/dismiss">) => {
  const user = await requireSession();
  return NextResponse.json(await dismissNotice(user, (await params).id));
});
