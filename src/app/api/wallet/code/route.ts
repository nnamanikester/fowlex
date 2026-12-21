import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { secondStep } from "@/lib/wallets/security";

/** Emails the signed-in person a two-step code for `{ purpose }` (withdraw, approve, bank, pin, settings). */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeatureOrPaused("online_payments");
  const body = await bodyOf(request);
  return NextResponse.json(await secondStep.send(user, body.purpose));
});
