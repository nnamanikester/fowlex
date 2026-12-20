import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { replyToSupport } from "@/lib/help/support-admin";
import { supportTicket } from "@/lib/help/support-desk";
import { bodyOf } from "@/lib/request-body";

/**
 * Answers it: `{ text, resolve? }`. The reply is kept in the conversation, emailed to the person and
 * shown to them in the app (Help → Your messages, with a new-reply badge). Answers with it in full.
 */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/support/[id]/reply">) => {
  await requireAdminPermission("support.reply");
  const id = (await params).id;
  await replyToSupport(id, await bodyOf(request));
  return NextResponse.json({ request: await supportTicket(id) });
});
