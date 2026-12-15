import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { previewWithdrawal } from "@/lib/wallets/withdrawals";

/** The charges on withdrawing `?amountKobo=`, and whether the wallet covers it, before confirming. */
export const GET = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeature("online_payments");
  return NextResponse.json(await previewWithdrawal(user, new URL(request.url).searchParams.get("amountKobo")));
});
