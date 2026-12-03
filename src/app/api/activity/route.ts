import { NextResponse } from "next/server";

import { listActivity } from "@/lib/activity/service";
import { apiRoute, requirePermission } from "@/lib/auth/guard";

/** Everything done on the farm, newest first, one item per action; `?before=` for the next page. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("activity.watch");
  const params = new URL(request.url).searchParams;
  return NextResponse.json(
    await listActivity(actor, { before: params.get("before"), limit: Number(params.get("limit")) || undefined }),
  );
});
