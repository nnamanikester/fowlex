import "server-only";

import { settleWaitingDeposits } from "./deposits";

/**
 * The wallets' settle pass: nothing that moved money is left unsettled when a webhook is lost.
 * Safe on any schedule and to run again: /api/cron/wallets (daily on Vercel Hobby, which allows a
 * cron once a day; every 10 minutes on Pro, a one-line change in vercel.json), the start of the
 * daily billing job, and (for one business, `businessId`) when its Finance page opens. Each part
 * never throws; a failure is logged and tried next time.
 */
export async function settleWallets(now = new Date(), { businessId }: { businessId?: string } = {}) {
  const deposits = await settleWaitingDeposits(now, { businessId });
  return { deposits };
}
