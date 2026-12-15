import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveWithdrawalRules } from "@/lib/wallets/withdrawals";

/** One country's withdrawal limits and review triggers, with a reason, audited. */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("withdrawals.freeze");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await saveWithdrawalRules(body));
});
