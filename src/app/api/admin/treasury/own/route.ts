import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { ownWithdrawalView, withdrawOwn } from "@/lib/wallets/own-withdrawal";

/** Fowlex's own withdrawal: what's its own, the company bank account, the latest withdrawals. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("payments.read");
  return NextResponse.json(await ownWithdrawalView());
});

/** Withdraws Fowlex's own money: `{ amountKobo, pin, code, key, reason }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("treasury.withdraw");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const w = await withdrawOwn(body);
  return NextResponse.json(
    { id: String(w._id), status: w.status, amountKobo: w.amountKobo, feeKobo: w.feeKobo, failure: w.failure },
    { status: 201 },
  );
});
