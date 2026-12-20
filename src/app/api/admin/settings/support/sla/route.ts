import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveSlaTargets, slaTargets } from "@/lib/help/support-desk";
import { bodyOf } from "@/lib/request-body";

/** How soon Fowlex answers, in hours per priority. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ targets: await slaTargets() });
});

/** Saves them: `{ urgent, high, normal, low, reason }`, audited. */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ targets: await saveSlaTargets(await bodyOf(request)) });
});
