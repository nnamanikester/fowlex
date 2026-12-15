import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { openWallets } from "@/lib/wallets/treasury";

/** Opens the wallets at Paystack's live balance, once (super admin, `{ reason }`, audited). */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await openWallets(body), { status: 201 });
});
