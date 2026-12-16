import { NextResponse } from "next/server";

import { applyEmailReport, resendSignatureValid } from "@/lib/operations/service";

/**
 * Resend's delivery reports (delivered, bounced, marked as spam), signed with
 * RESEND_WEBHOOK_SECRET: each sets its email's status in the log the console's Operations page
 * shows. Anything else is answered and ignored.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!resendSignatureValid(raw, request.headers))
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  return NextResponse.json({ matched: await applyEmailReport(payload) });
}
