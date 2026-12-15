import "server-only";

import { settleWaitingDeposits } from "./deposits";
import { settleWaitingPayouts } from "@/lib/payouts/service";

/**
 * The wallets' 10-minute job (/api/cron/wallets): nothing that moved money is left unsettled for
 * long when a webhook is lost. Money in still waiting is verified and settled; money out still held
 * (Paystack timed out, or its webhook never came) is verified and settled or released. Each part
 * never throws; a failure is logged and tried next time.
 */
export async function settleWallets(now = new Date()) {
  const deposits = await settleWaitingDeposits(now);
  const payouts = await settleWaitingPayouts(now);
  return { deposits, payouts };
}
