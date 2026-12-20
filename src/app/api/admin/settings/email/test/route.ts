import { NextResponse } from "next/server";

import { sendTestEmail } from "@/lib/admin/console-settings";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";

/** Sends this staff member a test email from Fowlex's sender. */
export const POST = adminRoute(async () => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "plans.edit") && !canAdmin(admin.role, "support.reply"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json(await sendTestEmail());
});
