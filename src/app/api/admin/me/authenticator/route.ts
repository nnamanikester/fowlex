import { NextResponse } from "next/server";

import { removeStaffAuthenticator, startStaffAuthenticator } from "@/lib/admin/account";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";

/** Starts an authenticator app beside the signed-in staff member's passkeys. */
export const POST = adminRoute(async () => {
  const admin = await requireAdmin();
  return NextResponse.json(await startStaffAuthenticator(admin), { headers: { "Cache-Control": "no-store" } });
});

/** Removes it `{ password }`, only beside a passkey. */
export const DELETE = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  await removeStaffAuthenticator(admin, (await bodyOf(request)).password);
  return new Response(null, { status: 204 });
});
