import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { sendOverdueReminders } from "@/lib/invoices/reminders";

/** Daily (vercel.json): reminds customers of invoices past their due date. Vercel sends CRON_SECRET. */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ sent: await runAs(SCHEDULE, () => sendOverdueReminders(new URL(request.url).origin)) });
}
