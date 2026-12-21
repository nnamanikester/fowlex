import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { createLog, pageLogs } from "@/lib/logs/service";
import { pageAsk } from "@/lib/paging";

/**
 * A page of a batch's logs, newest first, with the total (`?batchId=…&page=&size=`); with
 * `&date=YYYY-MM-DD`, the one covering that day (its own, or the week's or month's).
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("batch.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const date = params.get("date") || undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new HttpError(400, "invalid", "Ask for a day as YYYY-MM-DD.", "date");
  return NextResponse.json(await pageLogs(actor.farmId, params.get("batchId") ?? "", { date }, ask));
});

/** Records a batch's day. A resent log (same `requestId`) returns the saved one with 200. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("log.write");
  const { requestId, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { log, created } = await createLog(actor, body, {
    requestId: typeof requestId === "string" ? requestId : undefined,
  });
  return NextResponse.json(log, { status: created ? 201 : 200 });
});
