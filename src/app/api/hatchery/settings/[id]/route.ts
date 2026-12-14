import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { deleteSetting } from "@/lib/hatchery/settings";

/** Takes back a setting made by mistake: its eggs go back into stock. */
export const DELETE = apiRoute(async (_request: Request, context: RouteContext<"/api/hatchery/settings/[id]">) => {
  const actor = await requirePermission("log.write");
  await requireFeature("hatchery");
  await deleteSetting(actor, (await context.params).id);
  return new Response(null, { status: 204 });
});
