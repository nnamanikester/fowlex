import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { adminActionsOf } from "@/lib/admin/permissions";

/** Who is signed in to the console, and everything their role may do. */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  return NextResponse.json({ ...admin, actions: adminActionsOf(admin.role) });
});
