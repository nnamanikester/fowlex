import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { addStaffPasskey, staffSecurity } from "@/lib/admin/passkeys";
import { bodyOf } from "@/lib/request-body";
import { relyingPartyOf } from "@/lib/webauthn";

/** The signed-in staff member's ways in: authenticator, recovery codes left, and passkeys. */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  return NextResponse.json(await staffSecurity(admin), { headers: { "Cache-Control": "no-store" } });
});

/** Keeps a new passkey `{ response, name }` for the signed-in staff member. */
export const POST = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  const body = await bodyOf(request);
  return NextResponse.json(
    { passkey: await addStaffPasskey(admin, body.response, body.name, relyingPartyOf(request, "Fowlex Admin")) },
    { status: 201 },
  );
});
