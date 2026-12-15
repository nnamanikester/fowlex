import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { refundBillingPayment } from "@/lib/billing/admin";

/**
 * Gives back part or all of a payment to Fowlex, through Paystack: `{ amountKobo?, reason, key }`.
 * The same `key` again is the same refund, sent once.
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/payments/[paymentId]/refund">) => {
    await requireAdminPermission("refund.issue");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { id, paymentId } = await params;
    return NextResponse.json(await refundBillingPayment(id, paymentId, body));
  },
);
