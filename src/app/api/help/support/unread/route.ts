import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { markRepliesSeen, unreadReplies } from "@/lib/help/support";

/** How many of Fowlex's replies this person hasn't read yet: the Help menu's badge. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ unread: await unreadReplies(user) });
});

/** They've read them (Help → Your messages opened). */
export const POST = apiRoute(async () => {
  const user = await requireSession();
  await markRepliesSeen(user);
  return NextResponse.json({ unread: 0 });
});
