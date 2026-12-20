import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { appOrigin } from "@/lib/emails/send";
import { audienceChoices, messagesDesk, saveMessage } from "@/lib/messages/service";
import { bodyOf } from "@/lib/request-body";

/**
 * The Messages desk: one page of a view (`view`: all, draft, scheduled, live, ended; `q`), with counts,
 * each message's reach so far, and what a message can be aimed at (plans, states).
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("messages.send");
  const p = new URL(request.url).searchParams;
  const [desk, choices] = await Promise.all([
    messagesDesk({
      view: p.get("view") ?? undefined,
      q: p.get("q") ?? "",
      page: Number(p.get("page") ?? 1),
      size: Number(p.get("size") ?? 25),
    }),
    audienceChoices(),
  ]);
  return NextResponse.json({ ...desk, choices });
});

/** A new message: its content, audience, schedule and `email`; `publish: true` publishes it, else a draft. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("messages.send");
  return NextResponse.json(
    { message: await saveMessage(null, await bodyOf(request), { origin: appOrigin() }) },
    { status: 201 },
  );
});
