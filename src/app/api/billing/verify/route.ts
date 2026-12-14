import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { confirmCheckout } from "@/lib/billing/checkout";

/** Back from Paystack: `{ reference }`, checked with Paystack. Answers `{ status }`: success, pending or failed. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await confirmCheckout(actor, body.reference));
});
