import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, readOnlyRefusal, requireRole } from "@/lib/auth/guard";
import { readOnlyNow } from "@/lib/billing/subscriptions";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { accountLabel, securityOf, setBank } from "@/lib/wallets/security";

/**
 * Adds or changes the business's bank account for withdrawals (owners): `{ bankCode,
 * accountNumber, password, code }`. Every owner is told; withdrawals wait 48 hours.
 *
 * A business that only reads may add its first one (so it can withdraw its own money), with the
 * same password, code, emails and wait; changing one it has waits until it's paid (403 read_only).
 */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner");
  await requireFeatureOrPaused("online_payments");
  if ((await readOnlyNow(user.businessId)) && (await securityOf(user.businessId)).bank) throw readOnlyRefusal();
  const body = await bodyOf(request);
  const bank = await setBank(user, body);
  return NextResponse.json({ account: accountLabel(bank), changedAt: bank.verifiedAt.toISOString() });
});
