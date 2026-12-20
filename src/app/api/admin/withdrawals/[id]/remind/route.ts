import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";
import { remindBankFix } from "@/lib/wallets/withdrawals";

/** Emails the owners that a transfer failed because of their bank account: `{ reason }`, audited. */
export const POST = adminRoute(
  async (request: Request, context: RouteContext<"/api/admin/withdrawals/[id]/remind">) => {
    await requireAdminPermission("withdrawal.review");
    return NextResponse.json(await remindBankFix((await context.params).id, await bodyOf(request)));
  },
);
