import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { startCheckout } from "@/lib/billing/checkout";

/**
 * Starts paying for a plan: `{ plan, interval, farms }`. Answers `{ url }` (Paystack's checkout, to
 * go to), or `{ paid: true }` when a deal leaves nothing to pay. Owners, and a read-only business
 * too: paying is how it comes back.
 */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await startCheckout(actor, body, new URL(request.url).origin));
});
