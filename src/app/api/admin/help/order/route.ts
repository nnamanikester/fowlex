import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { reorderArticles } from "@/lib/help/admin";

/** Puts a category's guides in order: `{ category, ids }`, first to last. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as { category?: unknown; ids?: unknown };
  return NextResponse.json({ articles: await reorderArticles(body.category, body.ids) });
});
