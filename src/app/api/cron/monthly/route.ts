import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { sendMonthlySummaries } from "@/lib/finance/monthly-email";

/** The first of each month (vercel.json): emails owners how last month went. Vercel sends CRON_SECRET. */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ sent: await runAs(SCHEDULE, () => sendMonthlySummaries(new URL(request.url).origin)) });
}
