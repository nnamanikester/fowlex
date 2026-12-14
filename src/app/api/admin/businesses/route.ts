import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { listBusinesses } from "@/lib/plans/overrides";

/** Businesses for the console's list, each with its plan; `?q=` searches their names. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("businesses.read");
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ businesses: await listBusinesses({ q }) });
});
