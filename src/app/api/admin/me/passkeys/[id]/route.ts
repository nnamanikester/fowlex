import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { removeStaffPasskey, renameStaffPasskey } from "@/lib/admin/passkeys";
import { bodyOf } from "@/lib/request-body";

/** Renames one of the signed-in staff member's passkeys: `{ name }`. */
export const PATCH = adminRoute(async (request: Request, context: RouteContext<"/api/admin/me/passkeys/[id]">) => {
  const admin = await requireAdmin();
  await renameStaffPasskey(admin, (await context.params).id, (await bodyOf(request)).name);
  return new Response(null, { status: 204 });
});

/** Removes one (`{ password }`), unless it's their only way to give a second step. */
export const DELETE = adminRoute(async (request: Request, context: RouteContext<"/api/admin/me/passkeys/[id]">) => {
  const admin = await requireAdmin();
  await removeStaffPasskey(admin, (await context.params).id, (await bodyOf(request)).password);
  return new Response(null, { status: 204 });
});
