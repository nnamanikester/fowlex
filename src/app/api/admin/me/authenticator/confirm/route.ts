import { confirmStaffAuthenticator } from "@/lib/admin/account";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";

/** Turns the new authenticator app on with a code from it: `{ code }`. */
export const POST = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  await confirmStaffAuthenticator(admin, (await bodyOf(request)).code);
  return new Response(null, { status: 204 });
});
