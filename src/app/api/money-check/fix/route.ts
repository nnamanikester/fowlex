import { NextResponse } from "next/server";

import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { fixGap } from "@/lib/money-check/service";

/** Records the expense one gap was missing (`key`, and how it was paid or what it was for). */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.key !== "string") throw new HttpError(400, "invalid", "Choose what to put right.");
  return NextResponse.json(await fixGap(actor, body.key, body), { status: 201 });
});
