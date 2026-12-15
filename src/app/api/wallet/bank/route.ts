import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { accountLabel, setBank } from "@/lib/wallets/security";

/**
 * Adds or changes the business's bank account for withdrawals (owners): `{ bankCode,
 * accountNumber, password, code }`. Every owner is told; withdrawals wait 48 hours.
 */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner");
  await requireFeature("online_payments");
  const body = await bodyOf(request);
  const bank = await setBank(user, body);
  return NextResponse.json({ account: accountLabel(bank), changedAt: bank.verifiedAt.toISOString() });
});
