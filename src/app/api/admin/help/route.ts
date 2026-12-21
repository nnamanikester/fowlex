import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createArticle, listArticles } from "@/lib/help/admin";
import { pageAsk } from "@/lib/paging";

/**
 * A page of the guides in the help centre, drafts too, in its order: `?q=` words, `?category=` a
 * topic, `?status=` published or draft; with the total and counts by status.
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await listArticles({
      q: p.get("q") ?? "",
      category: p.get("category") ?? "",
      status: p.get("status") ?? "",
      ...pageAsk(p),
    }),
  );
});

/** Writes a new guide, as a draft. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ article: await createArticle(body) }, { status: 201 });
});
