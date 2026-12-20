import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";
import { bulkApprove } from "@/lib/wallets/withdrawal-desk";

/** Approves many low-risk withdrawals at once: `{ ids, reason }`, each audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("withdrawal.review");
  return NextResponse.json(await bulkApprove(await bodyOf(request)));
});
