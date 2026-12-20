import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { supportDesk } from "@/lib/help/support-desk";

/**
 * The Support inbox: one page of a queue (`queue`: unassigned, mine, open, waiting, resolved, all),
 * matching `q`, `priority` and `tag`, with every queue's count, the tags in use, the reply targets
 * and the strip.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await supportDesk({
      queue: p.get("queue") ?? undefined,
      q: p.get("q") ?? "",
      priority: p.get("priority") ?? "",
      tag: p.get("tag") ?? "",
      page: Number(p.get("page") ?? 1),
      size: Number(p.get("size") ?? 50),
    }),
  );
});
