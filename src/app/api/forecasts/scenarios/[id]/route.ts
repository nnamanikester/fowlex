import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { deleteScenario } from "@/lib/forecast/scenarios";

export const DELETE = apiRoute(async (_request: Request, context: RouteContext<"/api/forecasts/scenarios/[id]">) => {
  const actor = await requirePermission("finance.read");
  await requireFeature("what_if");
  await deleteScenario(actor, (await context.params).id);
  return new Response(null, { status: 204 });
});
