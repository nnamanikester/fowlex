import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { freezeWithdrawals } from "@/lib/wallets/withdrawals";

/** Freezes or unfreezes withdrawals: `{ businessId?, frozen, reason }` (no business: all of them). */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("withdrawals.freeze");
  const body = await bodyOf(request);
  return NextResponse.json(await freezeWithdrawals(body));
});
