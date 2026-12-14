import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { listSubscriptions } from "@/lib/billing/admin";

/** Every subscription, `?status=` (or `paused`) and `?q=` (a business's name), with the monthly revenue. */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "subscription.change") && !canAdmin(admin.role, "payments.read"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  const params = new URL(request.url).searchParams;
  return NextResponse.json(await listSubscriptions({ status: params.get("status") ?? "", q: params.get("q") ?? "" }));
});
