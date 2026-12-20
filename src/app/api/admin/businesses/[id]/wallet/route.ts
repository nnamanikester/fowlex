import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { bodyOf } from "@/lib/request-body";
import { fundBusinessWallet } from "@/lib/wallets/funding";

/**
 * Funds the business's wallet from Fowlex's own money (wallet.fund): `{ key, amountKobo, reason,
 * confirm }`, the business's name typed in `confirm`. The same key again funds once. Audited.
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/wallet">) => {
    await requireAdminPermission("wallet.fund");
    return NextResponse.json(await fundBusinessWallet((await params).id, await bodyOf(request)));
  },
);
