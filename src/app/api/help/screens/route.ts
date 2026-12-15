import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { screensFor } from "@/lib/help/service";

/** Each screen's guide for this person's role: what the "How this works" links open. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ screens: await screensFor(user) });
});
