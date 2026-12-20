import { NextResponse } from "next/server";

import { newStaffRecoveryCodes } from "@/lib/admin/account";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";

/** Ten new recovery codes for the signed-in staff member `{ password }`, shown once. */
export const POST = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  return NextResponse.json(
    { recoveryCodes: await newStaffRecoveryCodes(admin, (await bodyOf(request)).password) },
    { headers: { "Cache-Control": "no-store" } },
  );
});
