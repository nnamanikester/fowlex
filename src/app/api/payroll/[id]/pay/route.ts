import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { payRun, payRunPreview } from "@/lib/payroll/service";

/** Who would be paid, the charges on it, and whether the wallet covers it. Owners only. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/payroll/[id]/pay">) => {
  const actor = await requirePermission("payout.send");
  await requireFeature("payroll");
  await requireFeature("online_payments");
  return NextResponse.json(await payRunPreview(actor, (await context.params).id));
});

/** Sends everyone's pay still owed from the wallet through Paystack. Owners only. */
export const POST = apiRoute(async (_request: Request, context: RouteContext<"/api/payroll/[id]/pay">) => {
  const actor = await requirePermission("payout.send");
  await requireFeature("payroll");
  await requireFeature("online_payments");
  return NextResponse.json(await payRun(actor, (await context.params).id));
});
