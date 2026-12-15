import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { runBilling } from "@/lib/billing/renewals";
import { fromCron } from "@/lib/cron";
import { settleWallets } from "@/lib/wallets/jobs";

/**
 * Daily, early morning in Lagos (vercel.json): trials ending, renewals due, and the reminders of
 * trials and deals ending (src/lib/billing/renewals.ts). Vercel sends CRON_SECRET. Running it
 * again the same day charges and sends nothing twice.
 */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(
    await runAs(SCHEDULE, async () => {
      // Money whose webhook never came is settled first, whatever the wallets' own cron does.
      await settleWallets().catch((error) => console.error("[wallets] settling before billing", error));
      return runBilling(new Date(), new URL(request.url).origin);
    }),
  );
}
