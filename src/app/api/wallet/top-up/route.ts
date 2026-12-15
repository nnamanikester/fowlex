import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { startTopUp } from "@/lib/wallets/deposits";

/** Puts money in the business's wallet, by card or transfer. Owners and finance. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("payment.write");
  await requireFeature("online_payments");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await startTopUp(actor, body, new URL(request.url).origin), { status: 201 });
});
