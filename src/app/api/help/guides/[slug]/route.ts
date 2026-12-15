import { NextResponse } from "next/server";

import { apiRoute, HttpError, requireSession } from "@/lib/auth/guard";
import { guideBySlug } from "@/lib/help/service";

/** One published guide, for the "How this works" sheet. */
export const GET = apiRoute(async (_request: Request, { params }: RouteContext<"/api/help/guides/[slug]">) => {
  const user = await requireSession();
  const guide = await guideBySlug(user, (await params).slug);
  if (!guide) throw new HttpError(404, "not_found", "That guide isn't here.");
  return NextResponse.json({ guide });
});
