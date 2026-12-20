import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { replyAsPerson } from "@/lib/help/support";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";

/** Writes again in one of this person's conversations with Fowlex: `{ message }`. */
export const POST = apiRoute(async (request: Request, { params }: RouteContext<"/api/help/support/[id]">) => {
  const user = await requireSession();
  await limit(RULES.helpContactIp, ipOf(request));
  return NextResponse.json({ thread: await replyAsPerson(user, (await params).id, await bodyOf(request)) });
});
