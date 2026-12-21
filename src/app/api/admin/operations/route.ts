import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { jobsView } from "@/lib/operations/jobs";
import { emailLog, maintenanceNow, webhookEvents } from "@/lib/operations/service";
import { pageAsk } from "@/lib/paging";

/** One list's page and size, from its own `<list>Page` and `<list>Size`. */
const pageOf = (params: URLSearchParams, list: string) =>
  pageAsk(new URLSearchParams({ page: params.get(`${list}Page`) ?? "", size: params.get(`${list}Size`) ?? "" }), {
    size: 25,
  });

/**
 * The Operations page's state (operations.read): every scheduled job with its last run (one row a
 * job), a page of Paystack's webhook events (`?webhooks=failed` for the ones to replay;
 * `webhooksPage`, `webhooksSize`), a page of the email log (`?email=<status>`; `emailsPage`,
 * `emailsSize`) with the month's bounces, and the maintenance notice.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("operations.read");
  const params = new URL(request.url).searchParams;
  const [jobs, webhooks, email, maintenance] = await Promise.all([
    jobsView(),
    webhookEvents({ failed: params.get("webhooks") === "failed", ...pageOf(params, "webhooks") }),
    emailLog({ status: params.get("email") ?? "", ...pageOf(params, "emails") }),
    maintenanceNow(),
  ]);
  return NextResponse.json({ jobs, webhooks, email, maintenance });
});
