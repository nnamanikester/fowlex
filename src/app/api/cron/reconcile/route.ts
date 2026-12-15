import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { reconcileTreasury } from "@/lib/wallets/reconcile";
import { syncTreasury } from "@/lib/wallets/treasury";

/**
 * Daily (vercel.json, 04:45 UTC: Vercel Hobby allows a cron once a day; on Pro it can run several
 * times a day, a one-line change there): funding is booked, then Fowlex's Paystack ledger is
 * reconciled against the platform wallet and any difference raised on the Treasury page.
 */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(
    await runAs(SCHEDULE, async () => {
      await syncTreasury();
      const r = await reconcileTreasury();
      return r ? { differenceKobo: r.differenceKobo, differences: r.differences.length } : { reconciled: false };
    }),
  );
}
