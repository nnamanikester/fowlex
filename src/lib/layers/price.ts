import "server-only";

import { Types } from "mongoose";

import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { SalesOrderModel } from "@/models/sales-order";

/**
 * What a tray of eggs sells for: the average price a tray on eggs delivered in the last 90 days,
 * weighted by trays; null when the farm hasn't sold eggs lately.
 */
export async function eggTrayPrice(farmId: string, today: string) {
  await connectDb();
  const [row] = await SalesOrderModel.aggregate<{ trays: number; kobo: number }>([
    {
      $match: {
        farmId: new Types.ObjectId(farmId),
        status: { $in: ["delivered", "invoiced"] },
        deliveredOn: { $gte: addDays(today, -90), $lte: today },
        deletedAt: null,
      },
    },
    { $unwind: "$eggLines" },
    {
      $group: {
        _id: null,
        trays: { $sum: "$eggLines.trays" },
        kobo: { $sum: { $multiply: ["$eggLines.trays", "$eggLines.priceKobo"] } },
      },
    },
  ]);
  return row?.trays ? Math.round(row.kobo / row.trays) : null;
}
