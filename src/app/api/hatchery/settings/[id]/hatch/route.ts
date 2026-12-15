import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { can } from "@/lib/auth/permissions";
import { recordHatch } from "@/lib/hatchery/settings";

/**
 * Records hatch day. Anyone who keeps the daily log can put the chicks into stock; placing them in
 * a new batch needs the right to place batches. `confirm` places despite house warnings.
 */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/hatchery/settings/[id]/hatch">) => {
  const actor = await requirePermission("log.write");
  await requireFeature("hatchery");
  const { version, confirm, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.to === "batch" && !can(actor.role, "batch.write"))
    throw new HttpError(403, "forbidden", "Your role can't place a batch: put the chicks in stock instead.");
  return NextResponse.json(
    await recordHatch(actor, (await context.params).id, body, version, { confirm: confirm === true }),
  );
});
