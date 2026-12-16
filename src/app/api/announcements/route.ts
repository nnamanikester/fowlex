import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { noticesFor } from "@/lib/messages/service";

/** Fowlex's messages for this person now: what's new and notices they haven't put away. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ notices: await noticesFor(user) });
});
