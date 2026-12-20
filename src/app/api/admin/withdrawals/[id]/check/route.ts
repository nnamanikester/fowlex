import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { checkWithdrawal } from "@/lib/wallets/withdrawal-desk";

/** Asks Paystack where a sent withdrawal is, and settles it to match; the withdrawal in full after. */
export const POST = adminRoute(async (_: Request, context: RouteContext<"/api/admin/withdrawals/[id]/check">) => {
  await requireAdminPermission("withdrawal.review");
  return NextResponse.json(await checkWithdrawal((await context.params).id));
});
