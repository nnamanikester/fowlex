import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { addTestFunding } from "@/lib/wallets/treasury";

/** Test money into Fowlex's Paystack (the simulator only), booked as funding on the platform wallet. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("wallet.correct");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await addTestFunding(body.amountKobo));
});
