import { NextResponse } from "next/server";

import { fromCron } from "@/lib/cron";
import { today } from "@/lib/dates";
import { takeAllSnapshots } from "@/lib/forecast/snapshots";

/** The 1st of each month (vercel.json): saves every farm's forecast, to check against what happens. */
export async function GET(request: Request) {
  if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ saved: await takeAllSnapshots(today()) });
}
