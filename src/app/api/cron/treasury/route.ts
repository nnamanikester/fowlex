import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { fromCron } from "@/lib/cron";
import { syncTreasury } from "@/lib/wallets/treasury";

/**
 * Daily (vercel.json), besides every webhook and the console's Check now: funding that came into
 * Fowlex's Paystack is booked on the platform wallet, and Paystack's balance noted.
 */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runAs(SCHEDULE, () => syncTreasury()));
}
