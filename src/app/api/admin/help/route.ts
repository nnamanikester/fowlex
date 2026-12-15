import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createArticle, listArticles } from "@/lib/help/admin";

/** Every guide in the help centre, drafts too. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("help.edit");
  return NextResponse.json({ articles: await listArticles() });
});

/** Writes a new guide, as a draft. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ article: await createArticle(body) }, { status: 201 });
});
