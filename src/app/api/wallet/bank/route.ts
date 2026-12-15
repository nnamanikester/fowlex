import { NextResponse } from "next/server";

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
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const bank = await setBank(user, body);
  return NextResponse.json({ account: accountLabel(bank), changedAt: bank.verifiedAt.toISOString() });
});
