import { NextResponse } from "next/server";

import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { deviceOf, setPin } from "@/lib/wallets/security";

/** Sets or resets the person's withdrawal PIN: `{ pin, password, code }`. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeature("online_payments");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await setPin(user, body, deviceOf(request)));
});
