import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { subscriptionPanel } from "@/lib/billing/desk";

/** One business's subscription in full: its next charge priced, payments, invoices and history. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/subscriptions/[businessId]">) => {
    const admin = await requireAdmin();
    if (!canAdmin(admin.role, "subscription.change") && !canAdmin(admin.role, "payments.read"))
      throw new HttpError(403, "forbidden", "Your role can't do this.");
    return NextResponse.json(await subscriptionPanel((await params).businessId));
  },
);
