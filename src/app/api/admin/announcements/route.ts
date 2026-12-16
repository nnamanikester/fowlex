import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createAnnouncement, listAnnouncements, planChoices } from "@/lib/messages/service";
import { appOrigin } from "@/lib/emails/send";

/**
 * Every message to businesses (who it's for, whether it's showing, how many put it away), and the
 * plans a new one can be for.
 */
export const GET = adminRoute(async () => {
  await requireAdminPermission("messages.send");
  const [announcements, plans] = await Promise.all([listAnnouncements(), planChoices()]);
  return NextResponse.json({ announcements, plans });
});

/**
 * Writes one (`{ kind, title, body, audience, startsAt?, endsAt?, emailOwners? }`), audited, and
 * emails it to the owners now when asked. Links in the email lead to the app, not the console.
 */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("messages.send");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ announcement: await createAnnouncement(body, { origin: appOrigin() }) }, { status: 201 });
});
