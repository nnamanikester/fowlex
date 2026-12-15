import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { checkWaitingMoney } from "@/lib/wallets/checks";

/** Checks waiting money with Paystack: one (`{ kind, id }`) or the oldest 20 (`{}`), audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.check");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await checkWaitingMoney(body));
});
