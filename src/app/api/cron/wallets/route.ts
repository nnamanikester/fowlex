import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { settleWallets } from "@/lib/wallets/jobs";

/**
 * Daily (vercel.json: Vercel Hobby allows a cron once a day; on Pro, set it back to every 10
 * minutes): money whose webhook never came. Payments still waiting are
 * asked of Paystack by reference and settled, or let go once they run out
 * (src/lib/wallets/jobs.ts). Running it again settles nothing twice.
 */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runAs(SCHEDULE, () => settleWallets()));
}
