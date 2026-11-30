import { NextResponse } from "next/server";

import { fromCron } from "@/lib/cron";
import { sendHatcheryReminders } from "@/lib/hatchery/reminders";

/** Daily (vercel.json): tells staff the day before candling, the move to the hatcher and hatch day. */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ sent: await sendHatcheryReminders(new URL(request.url).origin) });
}
