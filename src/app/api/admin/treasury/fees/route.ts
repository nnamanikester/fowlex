import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { readRange } from "@/lib/analytics/period";
import { today } from "@/lib/dates";
import { failedTransfers, feeRates } from "@/lib/wallets/explorer";

/**
 * What Paystack really kept, by kind, for a period (`?period=`, as the dashboard's: last 30 days
 * by default), and the transfers it didn't send (payments.read).
 */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.read");
  const range = readRange(new URL(request.url).searchParams, today(), "last-30");
  const from = new Date(`${range.from}T00:00:00+01:00`);
  const to = new Date(`${range.to}T23:59:59.999+01:00`);
  const [rates, failed] = await Promise.all([feeRates(from, to), failedTransfers()]);
  return NextResponse.json({ from: range.from, to: range.to, rates, failed });
});
