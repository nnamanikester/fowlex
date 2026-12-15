import { NextResponse } from "next/server";

import { apiRoute, HttpError, requireRole } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { approveWithdrawal, declineWithdrawal } from "@/lib/wallets/withdrawals";

/**
 * A second owner's say on a withdrawal waiting for one: `{ decision: "approve", pin, code }`, or
 * `{ decision: "decline" }` (the one who asked can call it off too).
 */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/wallet/withdrawals/[id]">) => {
  const user = await requireRole("owner", "finance");
  await requireFeature("online_payments");
  const { id } = await context.params;
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (body.decision === "approve") return NextResponse.json(await approveWithdrawal(user, id, body));
  if (body.decision === "decline") return NextResponse.json(await declineWithdrawal(user, id));
  throw new HttpError(400, "invalid", "Approve or decline it.", "decision");
});
