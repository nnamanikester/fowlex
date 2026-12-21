import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk, sortAsk } from "@/lib/paging";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { WALLET_SORTS, walletFiltersOf, walletPage } from "@/lib/wallets/statement";

/**
 * A page of the wallet's movements in `?from=…&to=…` (this month when unsaid), newest first or by
 * `?sort=what|when|amount|charges&dir=`, filtered by `?kind=`, `?direction=credit|debit` and
 * `?q=`, with the total (`?page=&size=`).
 */
export const GET = apiRoute(async (request: Request) => {
  const user = await requirePermission("wallet.read");
  await requireFeatureOrPaused("online_payments");
  const params = new URL(request.url).searchParams;
  const ask = pageAsk(params);
  const sort = sortAsk(params, WALLET_SORTS);
  return NextResponse.json(await walletPage(user.businessId, walletFiltersOf(params), ask, undefined, sort));
});
