import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { updateSupport } from "@/lib/help/support-admin";
import { supportTicket } from "@/lib/help/support-desk";
import { bodyOf } from "@/lib/request-body";

type Context = RouteContext<"/api/admin/support/[id]">;

/** One message in full: its timeline, the business beside it, and the team. Marks it read for you. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ request: await supportTicket((await params).id) });
});

/**
 * Changes it: `{ status?, assign?: "me" | null | staffId, priority?, tags?, note? }`, each audited.
 * Answers with it in full, as GET does.
 */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  const id = (await params).id;
  await updateSupport(id, await bodyOf(request));
  return NextResponse.json({ request: await supportTicket(id) });
});
