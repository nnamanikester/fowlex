import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { walletLines } from "@/lib/wallets/statement";

/** Every movement of the wallet in `?from=…&to=…` (this month when unsaid), newest first. */
export const GET = apiRoute(async (request: Request) => {
  const user = await requirePermission("wallet.read");
  await requireFeature("online_payments");
  const params = new URL(request.url).searchParams;
  return NextResponse.json(
    await walletLines(user.businessId, {
      from: params.get("from") ?? undefined,
      to: params.get("to") ?? undefined,
    }),
  );
});
