import { NextResponse } from "next/server";

import { settingsOverview } from "@/lib/admin/console-settings";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";

/**
 * The Settings page: each section's values, who changed each last and when, each section's history,
 * and what this staff member may change. For staff who keep billing (plans.edit) or support.
 */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "plans.edit") && !canAdmin(admin.role, "support.reply"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json(await settingsOverview());
});
