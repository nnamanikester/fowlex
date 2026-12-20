import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";
import { retryWithdrawal } from "@/lib/wallets/withdrawals";

/** Sends a failed withdrawal again, once: `{ reason }`, audited. */
export const POST = adminRoute(async (request: Request, context: RouteContext<"/api/admin/withdrawals/[id]/retry">) => {
  await requireAdminPermission("withdrawal.review");
  return NextResponse.json(await retryWithdrawal((await context.params).id, await bodyOf(request)));
});
