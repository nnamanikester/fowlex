import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { choosePayments, paymentsOverview } from "@/lib/payments/online";
import { bodyOf } from "@/lib/request-body";

/** How customers pay (Settings → Payments, owners): `{ choice: "online" | "manual" }`. Answers the page's view. */
export const PATCH = apiRoute(async (request: Request) => {
  const owner = await requirePermission("settings.manage");
  await choosePayments(owner, (await bodyOf(request)).choice);
  return NextResponse.json(await paymentsOverview(owner));
});
