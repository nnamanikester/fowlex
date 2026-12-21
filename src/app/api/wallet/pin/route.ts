import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, requireRole } from "@/lib/auth/guard";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { deviceOf, setPin } from "@/lib/wallets/security";

/** Sets or resets the person's withdrawal PIN: `{ pin, password, code }`. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireRole("owner", "finance");
  await requireFeatureOrPaused("online_payments");
  const body = await bodyOf(request);
  return NextResponse.json(await setPin(user, body, deviceOf(request)));
});
