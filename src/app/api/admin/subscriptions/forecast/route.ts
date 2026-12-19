import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { renewalsForecast } from "@/lib/billing/desk";

/** What will be charged in the next 30 days (`?days=` 7 to 90), day by day, priced as it will be. */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "subscription.change") && !canAdmin(admin.role, "payments.read"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  const days = Number(new URL(request.url).searchParams.get("days") ?? 30);
  return NextResponse.json(await renewalsForecast(Number.isInteger(days) ? Math.min(90, Math.max(7, days)) : 30));
});
