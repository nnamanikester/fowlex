import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { dealDesk } from "@/lib/billing/deal-desk";

/**
 * The Deals desk: one page of a view (`view`: all, active, scheduled, ending, ended), matching `q`,
 * `kind` and `applies`, with counts by view and what deals forgo, a month and in all.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("deal.create");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await dealDesk({
      view: p.get("view") ?? undefined,
      q: p.get("q") ?? "",
      kind: p.get("kind") ?? "",
      applies: p.get("applies") ?? "",
      page: Number(p.get("page") ?? 1),
      size: Number(p.get("size") ?? 50),
    }),
  );
});
