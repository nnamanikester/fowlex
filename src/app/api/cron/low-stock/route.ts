import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { sendLowStockAlerts } from "@/lib/inventory/alerts";

/** Daily (vercel.json): emails owners about items that have just run low. Vercel sends CRON_SECRET. */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ sent: await runAs(SCHEDULE, () => sendLowStockAlerts(new URL(request.url).origin)) });
}
