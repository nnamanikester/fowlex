import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { reviewWithdrawal } from "@/lib/wallets/withdrawals";

/** Fowlex's review of a withdrawal: `{ approve, reason }`, audited. */
export const POST = adminRoute(async (request: Request, context: RouteContext<"/api/admin/withdrawals/[id]">) => {
  await requireAdminPermission("withdrawal.review");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await reviewWithdrawal((await context.params).id, body));
});
