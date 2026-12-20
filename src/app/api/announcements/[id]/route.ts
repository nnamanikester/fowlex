import { NextResponse } from "next/server";

import { apiRoute, requireSession } from "@/lib/auth/guard";
import { type ReceiptKind, recordReceipt } from "@/lib/messages/service";
import { bodyOf } from "@/lib/request-body";

/** What this person did with a message, once each: `{ what: "seen" | "dismissed" | "clicked" }`. */
export const POST = apiRoute(async (request: Request, { params }: RouteContext<"/api/announcements/[id]">) => {
  const user = await requireSession();
  const body = await bodyOf(request);
  return NextResponse.json(await recordReceipt(user, (await params).id, body.what as ReceiptKind));
});
