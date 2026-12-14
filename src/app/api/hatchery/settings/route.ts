import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { createSetting } from "@/lib/hatchery/settings";

/** Sets a breeder flock's eggs in an incubator: staff who keep the daily log can. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("log.write");
  await requireFeature("hatchery");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createSetting(actor, body), { status: 201 });
});
