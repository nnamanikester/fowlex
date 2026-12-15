import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { replyToSupport } from "@/lib/help/support-admin";

/** Answers it: `{ text, resolve? }`. The reply is emailed to the person and kept in the conversation. */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/support/[id]/reply">) => {
  await requireAdminPermission("support.reply");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ request: await replyToSupport((await params).id, body) });
});
