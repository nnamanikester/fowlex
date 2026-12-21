import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { deskFilters, subscriptionDesk } from "@/lib/billing/desk";
import { DESK_SORTABLE } from "@/lib/billing/desk-sorts";
import { pageAsk, sortAsk } from "@/lib/paging";

/**
 * The subscriptions desk: a page of rows for a view and filters (`?page=`, `?size=`), the whole
 * list ordered by `?sort=` (business, status, next) and `?dir=`, with the total,
 * counts by view, the strip for everything shown (not only the page), and the plans.
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "subscription.change") && !canAdmin(admin.role, "payments.read"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  const params = new URL(request.url).searchParams;
  return NextResponse.json(
    await subscriptionDesk({
      ...deskFilters(params),
      order: sortAsk(params, DESK_SORTABLE),
      ...pageAsk(params, { size: 50 }),
    }),
  );
});
