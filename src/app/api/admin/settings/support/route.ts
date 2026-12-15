import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { saveSupportContacts, supportContacts } from "@/lib/help/support";

/** Where businesses reach Fowlex from the app's Help menu: WhatsApp and email. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ contacts: await supportContacts() });
});

/** Saves them: `{ whatsapp, email }` (either may be empty, which hides it). */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ contacts: await saveSupportContacts(body) });
});
