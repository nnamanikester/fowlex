import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { syncTreasury } from "@/lib/wallets/treasury";

/** Checks Paystack now: funding since the last look is booked on the platform wallet. */
export const POST = adminRoute(async () => {
  await requireAdminPermission("payments.read");
  return NextResponse.json(await syncTreasury());
});
