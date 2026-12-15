import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveFundingAccount } from "@/lib/wallets/treasury";

/** Saves the top-up account the Paystack Dashboard shows (`{ bankName, accountNumber, accountName, reason }`). */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ funding: await saveFundingAccount(body) });
});
