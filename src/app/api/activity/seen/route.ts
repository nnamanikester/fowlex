import { markSeen } from "@/lib/activity/service";
import { apiRoute, requirePermission } from "@/lib/auth/guard";

/** They've opened their notifications: what's there is no longer new. */
export const POST = apiRoute(async () => {
  const actor = await requirePermission("activity.watch");
  await markSeen(actor);
  return new Response(null, { status: 204 });
});
