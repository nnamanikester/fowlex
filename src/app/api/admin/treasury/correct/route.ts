import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { correctDifference } from "@/lib/wallets/reconcile";

/** Puts a difference right with an adjustment: `{ key, amountKobo?, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = await bodyOf(request);
  return NextResponse.json(await correctDifference(body));
});
