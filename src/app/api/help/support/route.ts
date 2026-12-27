import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { MY_THREADS_PAGE, myThreads, sendSupportRequest, sentSupportRequest } from "@/lib/help/support";
import { requestIdOf } from "@/lib/offline/once";
import { pageAsk } from "@/lib/paging";
import { ipOf, limit, RULES } from "@/lib/rate-limit";

/** This person's conversations with Fowlex (Help → Your messages), a page at a time, and their unread replies. */
export const GET = apiRoute(async (request: Request) => {
  const user = await requireSession();
  return NextResponse.json(
    await myThreads(user, pageAsk(new URL(request.url).searchParams, { size: MY_THREADS_PAGE })),
  );
});

/** Sends Fowlex a message: `{ topic, message, page, screenshot?, requestId? }`; the rest is attached here. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSession();
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  // Sent from a phone's outbox again: the same message, not another try against the limit.
  const earlier = await sentSupportRequest(user, requestIdOf(body.requestId));
  if (earlier) return NextResponse.json({ thread: earlier });
  await limit(RULES.helpContactIp, ipOf(request));
  const thread = await sendSupportRequest(user, body, { userAgent: request.headers.get("user-agent") });
  return NextResponse.json({ thread }, { status: 201 });
});
