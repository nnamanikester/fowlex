import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { deleteIncubator, updateIncubator } from "@/lib/hatchery/service";

/** Saves an incubator. The body carries the `version` the form loaded, so a stale form is refused. */
export const PATCH = apiRoute(async (request: Request, context: RouteContext<"/api/incubators/[id]">) => {
  const actor = await requirePermission("batch.write");
  await requireFeature("hatchery");
  const { version, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await updateIncubator(actor, (await context.params).id, body, version));
});

/** Removes an incubator. */
export const DELETE = apiRoute(async (_request: Request, context: RouteContext<"/api/incubators/[id]">) => {
  const actor = await requirePermission("batch.write");
  await requireFeature("hatchery");
  await deleteIncubator(actor, (await context.params).id);
  return new Response(null, { status: 204 });
});
