import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { voteOnGuide } from "@/lib/help/service";

/** "Was this helpful?": `{ helpful: true | false }`, one answer per person (again changes it). */
export const POST = apiRoute(async (request: Request, { params }: RouteContext<"/api/help/guides/[slug]/vote">) => {
  const user = await requireSession();
  const body = ((await request.json().catch(() => null)) ?? {}) as { helpful?: unknown };
  return NextResponse.json(await voteOnGuide(user, (await params).slug, body.helpful));
});
