import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { jobsView } from "@/lib/operations/jobs";
import { emailLog, maintenanceNow, webhookEvents } from "@/lib/operations/service";

/**
 * The Operations page's state (operations.read): every scheduled job with its last run, Paystack's
 * webhook events (`?webhooks=failed` for the ones to replay), the email log (`?email=<status>`)
 * with the month's bounces, and the maintenance notice.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("operations.read");
  const params = new URL(request.url).searchParams;
  const [jobs, webhooks, email, maintenance] = await Promise.all([
    jobsView(),
    webhookEvents({ failed: params.get("webhooks") === "failed" }),
    emailLog({ status: params.get("email") ?? "" }),
    maintenanceNow(),
  ]);
  return NextResponse.json({ jobs, webhooks, email, maintenance });
});
