import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { myThreads, sendSupportRequest } from "@/lib/help/support";
import { ipOf, limit, RULES } from "@/lib/rate-limit";

/** This person's conversations with Fowlex (Help → Your messages). */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  return NextResponse.json({ threads: await myThreads(user) });
});

/** Sends Fowlex a message: `{ topic, message, page, screenshot? }`; the rest is attached here. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSession();
  await limit(RULES.helpContactIp, ipOf(request));
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const thread = await sendSupportRequest(user, body, { userAgent: request.headers.get("user-agent") });
  return NextResponse.json({ thread }, { status: 201 });
});
