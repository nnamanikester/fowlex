import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { requireFeature } from "@/lib/plans/guard";
import { walletPage } from "@/lib/wallets/statement";

/**
 * A page of the wallet's movements in `?from=…&to=…` (this month when unsaid), newest first,
 * filtered by `?kind=`, `?direction=credit|debit` and `?q=`, with the total (`?page=&size=`).
 */
export const GET = apiRoute(async (request: Request) => {
  const user = await requirePermission("wallet.read");
  await requireFeature("online_payments");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const value = (name: string) => params.get(name)?.trim() || undefined;
  return NextResponse.json(
    await walletPage(
      user.businessId,
      {
        from: value("from"),
        to: value("to"),
        kind: value("kind"),
        direction: value("direction") as "credit" | "debit" | undefined,
        q: value("q"),
      },
      ask,
    ),
  );
});
