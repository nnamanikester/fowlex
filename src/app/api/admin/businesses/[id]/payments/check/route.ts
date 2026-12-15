import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { checkBillingPayments } from "@/lib/billing/admin";

/**
 * Checks the business's waiting payments to Fowlex with Paystack: `{ paymentId }` for one, or
 * nothing for every one still waiting. Answers what each came to.
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/payments/check">) => {
    await requireAdminPermission("payments.check");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { id } = await params;
    return NextResponse.json(await checkBillingPayments(id, body));
  },
);
