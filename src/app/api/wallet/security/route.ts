import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { saveWalletSecurity } from "@/lib/wallets/security";

/**
 * Who may withdraw and when a second owner must approve (owners): `{ financeMayWithdraw,
 * approvalAboveKobo, password, code }`.
 */
export const PATCH = apiRoute(async (request: Request) => {
  const user = await requireRole("owner");
  await requireFeature("online_payments");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await saveWalletSecurity(user, body));
});
