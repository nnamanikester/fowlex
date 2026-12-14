import "server-only";

import { Types } from "mongoose";

import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import type { Scope } from "@/lib/finance/scope";
import { batchProjections } from "@/lib/forecast/projections";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments/rules";
import { PaymentModel } from "@/models/payment";

/** What customers paid between two days, by how they paid. */
export async function paymentMix(businessId: string, from: string, to: string): Promise<Record<PaymentMethod, number>> {
  await connectDb();
  const rows = await PaymentModel.aggregate<{ _id: PaymentMethod; kobo: number }>([
    { $match: { businessId: new Types.ObjectId(businessId), deletedAt: null, date: { $gte: from, $lte: to } } },
    { $group: { _id: "$method", kobo: { $sum: "$amountKobo" } } },
  ]);
  return Object.fromEntries(PAYMENT_METHODS.map((m) => [m, rows.find((r) => r._id === m)?.kobo ?? 0])) as Record<
    PaymentMethod,
    number
  >;
}

export type ComingSale = {
  batchId: string;
  code: string;
  saleOn: string;
  daysLeft: number;
  birds: number;
  /** At the price sales are projected at (9.1); null with no price to go on. */
  salesKobo: number | null;
};

/** The batches due to sell in the next 30 days, soonest first, from their projections (9.1). */
export async function comingSales(scope: Scope, today: string): Promise<ComingSale[]> {
  const { batches } = await batchProjections(scope, today);
  const until = addDays(today, 30);
  return batches
    .filter((b) => b.saleOn <= until)
    .map((b) => ({
      batchId: b.batchId,
      code: b.code,
      saleOn: b.saleOn,
      daysLeft: b.daysLeft,
      birds: b.birdsAtSale,
      salesKobo: b.price ? b.salesKobo : null,
    }));
}
