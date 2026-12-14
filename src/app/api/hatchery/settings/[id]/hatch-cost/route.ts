import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { today as lagosToday } from "@/lib/dates";
import { hatchCostSoFar } from "@/lib/hatchery/settings";

/** What hatching a setting today would cost so far: the eggs' value and its share of the hatchery. */
export const GET = apiRoute(
  async (_request: Request, context: RouteContext<"/api/hatchery/settings/[id]/hatch-cost">) => {
    const actor = await requirePermission("log.write");
    await requireFeature("hatchery");
    const cost = await hatchCostSoFar(actor.farmId, (await context.params).id, lagosToday());
    if (!cost) throw new HttpError(404, "not_found", "That setting doesn't exist any more.");
    return NextResponse.json(cost);
  },
);
