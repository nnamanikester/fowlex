import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { withdrawalDetail } from "@/lib/wallets/withdrawal-desk";
import { reviewWithdrawal } from "@/lib/wallets/withdrawals";

/** One withdrawal in full: its risk, its story, Paystack's word on it and the wallet it comes from. */
export const GET = adminRoute(async (_: Request, context: RouteContext<"/api/admin/withdrawals/[id]">) => {
  await requireAdminPermission("payments.read");
  return NextResponse.json(await withdrawalDetail((await context.params).id));
});

/** Fowlex's review of a withdrawal: `{ approve, reason }`, audited. */
export const POST = adminRoute(async (request: Request, context: RouteContext<"/api/admin/withdrawals/[id]">) => {
  await requireAdminPermission("withdrawal.review");
  const body = await bodyOf(request);
  return NextResponse.json(await reviewWithdrawal((await context.params).id, body));
});
