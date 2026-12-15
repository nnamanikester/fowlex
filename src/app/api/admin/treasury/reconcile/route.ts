import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { reconcileTreasury } from "@/lib/wallets/reconcile";
import { syncTreasury } from "@/lib/wallets/treasury";

/** Reconcile now: funding booked, then Paystack's ledger checked against the platform wallet. */
export const POST = adminRoute(async () => {
  await requireAdminPermission("payments.check");
  await syncTreasury();
  return NextResponse.json(await reconcileTreasury());
});
