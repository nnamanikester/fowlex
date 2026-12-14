import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { manageSubscription } from "@/lib/billing/admin";

/**
 * Changes the business's subscription: `{ action, reason, … }` with action plan (`plan`, `interval`,
 * `farms`), dates (`trialEndsAt` or `nextChargeAt`), free_months (`months`), pause, resume or
 * cancel (`when`: now or period_end). Audited with its reason.
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/subscription">) => {
    await requireAdminPermission("subscription.change");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return NextResponse.json(await manageSubscription((await params).id, body));
  },
);
