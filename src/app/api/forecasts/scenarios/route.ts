import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { listScenarios, MAX_SCENARIOS, saveScenario } from "@/lib/forecast/scenarios";
import { pageAsk } from "@/lib/paging";

/** What-if plans kept to compare, newest first, a page at a time (`?page=`, `?size=`; twelve by default). */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("finance.read");
  await requireFeature("what_if");
  const ask = pageAsk(new URL(request.url).searchParams, { size: MAX_SCENARIOS });
  return NextResponse.json(await listScenarios(actor.businessId, ask));
});

export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("finance.read");
  await requireFeature("what_if");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await saveScenario(actor, body), { status: 201 });
});
