import "server-only";

import { settleWaitingDeposits } from "./deposits";
import { settleWaitingOwn } from "./own-withdrawal";
import { settleWaitingWithdrawals } from "./withdrawals";
import { settleWaitingPayouts } from "@/lib/payouts/service";

/**
 * The wallets' settle pass: nothing that moved money is left unsettled when a webhook is lost.
 * Money in still waiting is verified and settled; money out still held (Paystack timed out, or its
 * webhook never came) is verified and settled or released; withdrawals waiting for a second owner
 * past 24 hours expire, and approved ones not yet sent are sent. Safe on any schedule and to run again:
 * /api/cron/wallets (daily on Vercel Hobby, which allows a cron once a day; every 10 minutes on Pro,
 * a one-line change in vercel.json), the start of the daily billing job, and (for one business,
 * `businessId`) when its Finance page opens. Each part never throws; a failure is logged and tried
 * next time.
 */
export async function settleWallets(now = new Date(), { businessId }: { businessId?: string } = {}) {
  const deposits = await settleWaitingDeposits(now, { businessId });
  const payouts = await settleWaitingPayouts(now, { businessId });
  const withdrawals = await settleWaitingWithdrawals(now, { businessId });
  // Fowlex's own withdrawal belongs to no business: only on the whole pass.
  if (!businessId) await settleWaitingOwn(now);
  return { deposits, payouts, withdrawals };
}
