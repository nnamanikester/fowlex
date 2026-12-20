import { NextResponse } from "next/server";

import { renameStaff } from "@/lib/admin/account";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";

/** Changes the signed-in staff member's name: `{ name }`. */
export const PATCH = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  return NextResponse.json(await renameStaff(admin, (await bodyOf(request)).name));
});
