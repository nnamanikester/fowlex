import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { deviceOf } from "@/lib/wallets/security";
import { requestWithdrawal, withdrawPanel } from "@/lib/wallets/withdrawals";

/** The withdraw part of the wallet page: the bank account, the PIN, the rules and recent withdrawals. */
export const GET = apiRoute(async () => {
  const user = await requireRole("owner", "finance");
  await requireFeatureOrPaused("online_payments");
  return NextResponse.json(await withdrawPanel(user));
});

/**
 * Asks for a withdrawal to the business's bank account: `{ amountKobo, pin, code, key }`, `key`
 * made once by the screen per request (the same key twice is one withdrawal).
 */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeatureOrPaused("online_payments");
  const body = await bodyOf(request);
  return NextResponse.json(await requestWithdrawal(user, body, deviceOf(request)), { status: 201 });
});
