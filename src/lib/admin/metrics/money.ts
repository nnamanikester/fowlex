import "server-only";

import { PAYSTACK_REGION } from "@/lib/wallets/treasury";
import { WalletTransactionModel } from "@/models/wallet-transaction";

// ---------------------------------------------------------------------------------------------
// Wallets

type WalletDay = { day: string; platform: number; business: number; platformFlow: number; businessFlow: number };

/** Categories where Fowlex's charge is earned: money moving through wallets. */
const FLOWS = ["payment", "deposit", "payout", "withdrawal"];

/** Each Lagos day's movement on the platform wallet and on business wallets, in this mode. */
export async function walletDays(mode: "test" | "live"): Promise<WalletDay[]> {
  const net = {
    $cond: [
      { $eq: ["$direction", "credit"] },
      { $subtract: ["$amount", "$charge"] },
      { $multiply: [{ $add: ["$amount", "$charge"] }, -1] },
    ],
  };
  const rows = await WalletTransactionModel.aggregate<{
    _id: { day: string; owner: string };
    net: number;
    flow: number;
  }>([
    {
      $match: {
        mode,
        countryCode: PAYSTACK_REGION.countryCode,
        currency: PAYSTACK_REGION.currency,
        status: { $in: ["success", "reversed"] },
      },
    },
    {
      $group: {
        _id: {
          day: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: { $ifNull: ["$settledAt", "$createdAt"] },
              timezone: "Africa/Lagos",
            },
          },
          owner: "$ownerType",
        },
        net: { $sum: net },
        flow: { $sum: { $cond: [{ $in: ["$category", FLOWS] }, net, 0] } },
      },
    },
  ]);
  const byDay = new Map<string, WalletDay>();
  for (const r of rows) {
    const day = byDay.get(r._id.day) ?? { day: r._id.day, platform: 0, business: 0, platformFlow: 0, businessFlow: 0 };
    if (r._id.owner === "platform") {
      day.platform += r.net;
      day.platformFlow += r.flow;
    } else {
      day.business += r.net;
      day.businessFlow += r.flow;
    }
    byDay.set(r._id.day, day);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** What the wallets held at the end of a Lagos day: platform, businesses, and ours. */
export function walletsAt(days: WalletDay[], day: string) {
  let platform = 0;
  let held = 0;
  for (const d of days) {
    if (d.day > day) break;
    platform += d.platform;
    held += d.business;
  }
  return { platform, held, ours: platform - held };
}

/** Fowlex's charges earned over days: what the platform kept beyond what businesses got. */
export const chargesIn = (days: WalletDay[], from: string, to: string) =>
  days.filter((d) => d.day >= from && d.day <= to).reduce((s, d) => s + d.platformFlow - d.businessFlow, 0);
