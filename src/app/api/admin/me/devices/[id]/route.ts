import { endAdminDevice } from "@/lib/admin/devices";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { HttpError } from "@/lib/auth/guard";

/** Signs one of the staff member's console devices out. */
export const DELETE = adminRoute(async (_request: Request, context: RouteContext<"/api/admin/me/devices/[id]">) => {
  const admin = await requireAdmin();
  if (!(await endAdminDevice(admin.id, (await context.params).id)))
    throw new HttpError(404, "not_found", "That device is signed out already.");
  return new Response(null, { status: 204 });
});
