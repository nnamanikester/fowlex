import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { treasuryView } from "@/lib/wallets/treasury";

/** Fowlex's Paystack beside the platform wallet: both balances, the difference, both ledgers. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("payments.read");
  return NextResponse.json(await treasuryView());
});
