import "server-only";

import { settleWaitingDeposits } from "./deposits";

/**
 * The wallets' 10-minute job (/api/cron/wallets): nothing that moved money is left unsettled for
 * long when a webhook is lost. Each part never throws; a failure is logged and tried next time.
 */
export async function settleWallets(now = new Date()) {
  const deposits = await settleWaitingDeposits(now);
  return { deposits };
}
