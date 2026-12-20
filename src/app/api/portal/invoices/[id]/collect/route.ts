import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { collectByTransfer } from "@/lib/collections/service";
import { portalInvoice } from "@/lib/portal/service";
import { limit, RULES } from "@/lib/rate-limit";

/** Pay now: a bank account for the customer's own invoice. */
export const POST = apiRoute(async (_request: Request, context: RouteContext<"/api/portal/invoices/[id]/collect">) => {
  const user = await requireSession();
  await requireFeature("contracts");
  await requireFeature("online_payments");
  await limit(RULES.portalPayAccount, user.accountId);
  const { id } = await context.params;
  await portalInvoice(user, id);
  return NextResponse.json(await collectByTransfer(user.businessId, id, user.id), { status: 201 });
});
