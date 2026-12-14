import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { listScenarios, saveScenario } from "@/lib/forecast/scenarios";

/** What-if plans kept to compare. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("finance.read");
  await requireFeature("what_if");
  return NextResponse.json(await listScenarios(actor.businessId));
});

export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("finance.read");
  await requireFeature("what_if");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await saveScenario(actor, body), { status: 201 });
});
