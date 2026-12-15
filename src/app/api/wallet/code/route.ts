import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { secondStep } from "@/lib/wallets/security";

/** Emails the signed-in person a two-step code for `{ purpose }` (withdraw, approve, bank, pin, settings). */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeature("online_payments");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await secondStep.send(user, body.purpose));
});
