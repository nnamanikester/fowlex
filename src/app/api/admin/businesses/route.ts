import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { businessDirectory } from "@/lib/admin/businesses";

/**
 * Businesses for the console's list (plan step 7.2), each with its owner, plan, subscription,
 * farms, people, activity, monthly amount and health; `?q=` searches names, owners and emails,
 * `?view=` (past_due, trialing, at_risk, suspended), `?plan=` and `?status=` filter. With how many
 * are in each view, and the plans there are to filter by.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("businesses.read");
  const params = new URL(request.url).searchParams;
  const { rows, counts, plans } = await businessDirectory({
    q: params.get("q") ?? "",
    view: params.get("view") ?? "",
    plan: params.get("plan") ?? "",
    status: params.get("status") ?? "",
  });
  return NextResponse.json({ businesses: rows, counts, plans });
});
