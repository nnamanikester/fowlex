import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveWithdrawalRules } from "@/lib/wallets/withdrawals";

/** One country's withdrawal limits and review triggers, with a reason, audited. */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("withdrawals.freeze");
  const body = await bodyOf(request);
  return NextResponse.json(await saveWithdrawalRules(body));
});
