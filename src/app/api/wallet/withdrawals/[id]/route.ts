import { NextResponse } from "next/server";

import { bodyOf } from "@/lib/request-body";
import { apiRoute, HttpError, requireRole } from "@/lib/auth/guard";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { approveWithdrawal, declineWithdrawal } from "@/lib/wallets/withdrawals";

/**
 * A second owner's say on a withdrawal waiting for one: `{ decision: "approve", pin, code }`, or
 * `{ decision: "decline" }` (the one who asked can call it off too).
 */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/wallet/withdrawals/[id]">) => {
  const user = await requireRole("owner", "finance");
  await requireFeatureOrPaused("online_payments");
  const { id } = await context.params;
  const body = await bodyOf(request);
  if (body.decision === "approve") return NextResponse.json(await approveWithdrawal(user, id, body));
  if (body.decision === "decline") return NextResponse.json(await declineWithdrawal(user, id));
  throw new HttpError(400, "invalid", "Approve or decline it.", "decision");
});
