import { NextResponse } from "next/server";

import { searchAudit, staffChoices } from "@/lib/admin/audit-search";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/**
 * The admin audit log, a page at a time: `?view=&admin=&action=&business=&type=&record=&request=&q=
 * &from=&to=` (each optional; days as 2026-12-14), then `cursor=` (the last page's `next`) or
 * `page=`, and `size=`. Newest first, with the total and the staff list for the filter.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("audit.read");
  const params = new URL(request.url).searchParams;
  const get = (name: string) => params.get(name)?.trim() || undefined;
  const number = (name: string) => (get(name) ? Number(get(name)) : undefined);
  const [result, staff] = await Promise.all([
    searchAudit({
      view: get("view"),
      admin: get("admin"),
      action: get("action"),
      business: get("business"),
      type: get("type"),
      record: get("record"),
      request: get("request"),
      q: get("q"),
      from: get("from"),
      to: get("to"),
      cursor: get("cursor"),
      page: number("page"),
      size: number("size"),
    }),
    staffChoices(),
  ]);
  return NextResponse.json({ ...result, staff });
});
