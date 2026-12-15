import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { withdrawalQueue } from "@/lib/wallets/withdrawals";

/** The Withdrawals page: what waits for review, the latest, what's frozen and the rules. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("payments.read");
  return NextResponse.json(await withdrawalQueue());
});
