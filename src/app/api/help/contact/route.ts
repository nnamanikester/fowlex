import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { supportContacts } from "@/lib/help/support";

/** Fowlex's WhatsApp and email for the Help menu (empty when not set), with the business's name for the first message. */
export const GET = apiRoute(async () => {
  await requireSession();
  return NextResponse.json({ contacts: await supportContacts() });
});
