import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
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
  const body = await bodyOf(request);
  return NextResponse.json(await saveWalletSecurity(user, body));
});
