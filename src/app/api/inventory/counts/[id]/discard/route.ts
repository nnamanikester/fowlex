import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { discardCount } from "@/lib/inventory/counts";

/** Throws a count away: nothing changes in stock. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/inventory/counts/[id]/discard">) => {
  const actor = await requirePermission("inventory.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  await discardCount(actor, (await context.params).id, body);
  return new Response(null, { status: 204 });
});
