import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { type DeskFilters, subscriptionDesk } from "@/lib/billing/desk";
import { pageAsk } from "@/lib/paging";

const FILTERS = [
  "view",
  "q",
  "plan",
  "version",
  "interval",
  "status",
  "from",
  "to",
  "min",
  "max",
  "deal",
  "card",
] as const;

/**
 * The subscriptions desk: a page of rows for a view and filters (`?page=`, `?size=`) with the total,
 * counts by view, the strip for everything shown (not only the page), and the plans.
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "subscription.change") && !canAdmin(admin.role, "payments.read"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  const params = new URL(request.url).searchParams;
  const filters: DeskFilters = Object.fromEntries(FILTERS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));
  return NextResponse.json(await subscriptionDesk({ ...filters, ...pageAsk(params, { size: 50 }) }));
});
