import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { linkDifference } from "@/lib/wallets/reconcile";

/** Links Paystack rows to the line Fowlex booked for them: `{ key, toKey, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await linkDifference(body));
});
