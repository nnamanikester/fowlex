import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { startCardCheck } from "@/lib/billing/trials";
import { bodyOf } from "@/lib/request-body";

/**
 * Puts a card on file: Paystack's card checkout for a ₦50 check, refunded once the card is saved.
 * A trial that needs a card starts then. `{ returnTo? }`: where Paystack sends them back (the billing
 * page, or setup). Answers `{ url }`. Owners.
 */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = await bodyOf(request);
  return NextResponse.json(await startCardCheck(actor, new URL(request.url).origin, body.returnTo));
});
