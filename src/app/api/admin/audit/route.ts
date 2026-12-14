import { NextResponse } from "next/server";

import { searchAudit, staffChoices } from "@/lib/admin/audit-search";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/**
 * The admin audit log: `?admin=&action=&business=&from=&to=` (each optional; days as 2026-12-14),
 * newest first, with the staff list for the filter.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("audit.read");
  const params = new URL(request.url).searchParams;
  const get = (name: string) => params.get(name)?.trim() || undefined;
  const [result, staff] = await Promise.all([
    searchAudit({
      admin: get("admin"),
      action: get("action"),
      business: get("business"),
      from: get("from"),
      to: get("to"),
    }),
    staffChoices(),
  ]);
  return NextResponse.json({ ...result, staff });
});
