import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { messagesFor } from "@/lib/messages/service";

/** Fowlex's messages for this person now: What's new and notices they haven't put away. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ messages: await messagesFor(user) });
});
