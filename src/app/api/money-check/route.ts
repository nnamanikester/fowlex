import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { findGaps } from "@/lib/money-check/service";

/** What in the farm's records cost money with no expense behind it. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("expense.write");
  return NextResponse.json(await findGaps(actor.farmId));
});
