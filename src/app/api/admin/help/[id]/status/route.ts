import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { setArticleStatus } from "@/lib/help/admin";

/** Publishes a guide or takes it back to a draft: `{ status: "published" | "draft" }`. */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/help/[id]/status">) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as { status?: unknown };
  return NextResponse.json({ article: await setArticleStatus((await params).id, body.status) });
});
