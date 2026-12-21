import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { appOrigin } from "@/lib/emails/send";
import { deleteDraft, messageDetail, saveMessage } from "@/lib/messages/service";
import { bodyOf } from "@/lib/request-body";

type Context = RouteContext<"/api/admin/announcements/[id]">;

/** One message in full: content, audience, schedule, reach and what people did. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("messages.send");
  return NextResponse.json({ message: await messageDetail((await params).id) });
});

/** Saves changes (as POST takes them; `publish: true` publishes a draft), audited. */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("messages.send");
  return NextResponse.json({
    message: await saveMessage((await params).id, await bodyOf(request), { origin: appOrigin() }),
  });
});

/** Deletes a draft, audited. */
export const DELETE = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("messages.send");
  await deleteDraft((await params).id);
  return new NextResponse(null, { status: 204 });
});
