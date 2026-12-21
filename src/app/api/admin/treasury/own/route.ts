import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { pageAsk } from "@/lib/paging";
import { OWN_PAGE, ownWithdrawalView, withdrawOwn } from "@/lib/wallets/own-withdrawal";

/**
 * Fowlex's own withdrawal: what's its own, the company bank account, and a page of its withdrawals
 * (`?page=`, `?size=`; five a page unless asked), newest first, with the total.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.read");
  const ask = pageAsk(new URL(request.url).searchParams, { size: OWN_PAGE });
  return NextResponse.json(await ownWithdrawalView(new Date(), ask));
});

/** Withdraws Fowlex's own money: `{ amountKobo, pin, code, key, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("treasury.withdraw");
  const body = await bodyOf(request);
  const w = await withdrawOwn(body);
  return NextResponse.json(
    { id: String(w._id), status: w.status, amountKobo: w.amountKobo, feeKobo: w.feeKobo, failure: w.failure },
    { status: 201 },
  );
});
