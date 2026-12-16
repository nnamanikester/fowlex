import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { setMaintenance } from "@/lib/operations/service";

/**
 * Puts the notice across the app up (`{ message, until? }`) or takes it down (`{ off: true }`)
 * (operations.run). Audited.
 */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("operations.run");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ maintenance: await setMaintenance(body) });
});
