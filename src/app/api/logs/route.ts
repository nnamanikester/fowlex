import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { createLog, logFilters, pageLogs } from "@/lib/logs/service";
import { pageAsk } from "@/lib/paging";

/**
 * A page of a batch's logs, newest first, with the total (`?batchId=…&page=&size=`); with
 * `&date=YYYY-MM-DD`, the one covering that day (its own, or the week's or month's). `?sort=` one
 * of `LOG_SORTS` and `?dir=asc|desc` order it.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("batch.read");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const { batchId, ...filters } = logFilters(params);
  return NextResponse.json(await pageLogs(actor.farmId, batchId, filters, ask));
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
