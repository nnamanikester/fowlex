import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { consoleSearch } from "@/lib/admin/search";

/**
 * The console's ⌘K search: `?q=` finds businesses and staff, only those the signed-in role may
 * open (src/lib/admin/search.ts). Any signed-in staff member may ask; a role that can open
 * neither gets nothing.
 */
export const GET = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ results: await consoleSearch(admin.role, q) });
});
