import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { reverseLine } from "@/lib/wallets/reconcile";

/** Reverses a platform wallet line booked by mistake: `{ lineId, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await reverseLine(body));
});
