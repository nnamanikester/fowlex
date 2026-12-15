import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { linkDifference } from "@/lib/wallets/reconcile";

/** Links Paystack rows to the line Fowlex booked for them: `{ key, toKey, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = await bodyOf(request);
  return NextResponse.json(await linkDifference(body));
});
