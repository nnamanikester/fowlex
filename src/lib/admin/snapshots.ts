import "server-only";

import { standingNow } from "./metrics";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { asPlatform } from "@/lib/tenancy/context";
import { walletMode } from "@/lib/wallets/mode";
import { position } from "@/lib/wallets/platform";
import { PAYSTACK_REGION } from "@/lib/wallets/treasury";
import { MetricSnapshotModel } from "@/models/metric-snapshot";

/**
 * Today's MetricSnapshot, from the daily billing job: monthly recurring revenue, paying businesses
 * and trials (as the Subscriptions list counts them now), and the money held for businesses, in the
 * platform wallet and Fowlex's own (position()), in this server's mode. Running it again the same
 * day replaces that day's: one per Lagos day and mode.
 */
export async function takeMetricSnapshot(now: Date = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const mode = walletMode();
    const day = lagosToday(now);
    const [standing, money] = await Promise.all([standingNow(), position(PAYSTACK_REGION, mode)]);
    const values = {
      mrrKobo: standing.mrr,
      paying: standing.paying,
      trials: standing.trials,
      heldKobo: money.held,
      platformKobo: money.platform,
      oursKobo: money.ours,
      takenAt: now,
    };
    await MetricSnapshotModel.updateOne({ day, mode }, { $set: values }, { upsert: true });
    return { day, mode, ...values };
  });
}
