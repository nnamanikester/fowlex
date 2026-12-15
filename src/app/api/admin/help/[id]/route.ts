import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { articleById, deleteArticle, updateArticle } from "@/lib/help/admin";

type Context = RouteContext<"/api/admin/help/[id]">;

/** One guide, to edit. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("help.edit");
  return NextResponse.json({ article: await articleById((await params).id) });
});

/** Saves a guide's changes; a published one shows them in the app at once. */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ article: await updateArticle((await params).id, body) });
});

/** Deletes a draft. */
export const DELETE = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("help.edit");
  await deleteArticle((await params).id);
  return NextResponse.json({ ok: true });
});
