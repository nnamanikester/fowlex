import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { supportThread, updateSupport } from "@/lib/help/support-admin";

type Context = RouteContext<"/api/admin/support/[id]">;

/** One conversation, with everything attached. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ request: await supportThread((await params).id) });
});

/** Its status, who's on it, or a note: `{ status?, assign?: "me" | null, note? }`. */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ request: await updateSupport((await params).id, body) });
});
