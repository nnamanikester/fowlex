import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { recordHomeScreen } from "@/lib/install/service";

/**
 * Fowlex is open from this person's home screen: the app says so when it finds itself running as
 * an installed app. Kept once, for their account; again is fine (200 either way, `first` says
 * whether it was new).
 */
export const POST = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ first: await recordHomeScreen(user) });
});
