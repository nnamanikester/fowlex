import "server-only";

import { Types } from "mongoose";

import { HttpError } from "@/lib/auth/guard";
import { contractFor } from "@/lib/contracts/service";
import type { Pricing } from "@/lib/contracts/rules";
import { isISODate } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { readSettings } from "@/lib/settings/service";
import { farmPrices } from "@/lib/shop/service";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

export type Price = {
  pricing: Pricing;
  /** Null when there's no contract and no default price per kg in Settings. */
  priceKobo: number | null;
  contract: { id: string; number: string } | null;
};

/** What a customer pays on a day: their running contract's price, or the farm's usual price. */
export async function priceFor(businessId: string, customerId: string, day: string): Promise<Price> {
  const contract = await contractFor(businessId, customerId, day);
  if (contract)
    return {
      pricing: contract.pricing,
      priceKobo: contract.priceKobo,
      contract: { id: contract.id, number: contract.number },
    };
  // The farm's usual price, the first on its list (or its price per kg, from Settings).
  const [usual] = await farmPrices(businessId);
  if (usual) return { pricing: usual.pricing, priceKobo: usual.priceKobo, contract: null };
  return {
    pricing: "perKg",
    priceKobo: (await readSettings(businessId)).defaultPricePerKgKobo ?? null,
    contract: null,
  };
}

/**
 * What a customer owes or has coming: orders not yet on an invoice (to deliver or delivered),
 * and what's left to pay on their invoices (drafts too: the birds have gone).
 */
export async function outstanding(businessId: string, customerId: string, exceptOrderId?: unknown) {
  await connectDb();
  const match = { businessId: new Types.ObjectId(businessId), customerId: new Types.ObjectId(customerId) };
  const [[orders], [invoices]] = await Promise.all([
    SalesOrderModel.aggregate<{ kobo: number }>([
      {
        $match: {
          ...match,
          status: { $in: ["pending", "delivered"] },
          // An order with its invoice is counted once, in what's left on the invoice.
          invoiceId: null,
          ...(exceptOrderId ? { _id: { $ne: exceptOrderId } } : {}),
        },
      },
      { $group: { _id: null, kobo: { $sum: "$totalKobo" } } },
    ]),
    InvoiceModel.aggregate<{ kobo: number }>([
      {
        $match: {
          ...match,
          state: { $ne: "void" },
          // The order being changed is counted at its new total: its own invoice is left out.
          ...(exceptOrderId ? { orderIds: { $ne: [exceptOrderId] } } : {}),
        },
      },
      { $group: { _id: null, kobo: { $sum: { $max: [0, { $subtract: ["$totalKobo", "$paidKobo"] }] } } } },
    ]),
  ]);
  return (orders?.kobo ?? 0) + (invoices?.kobo ?? 0);
}

export type Quote = Price & { owedKobo: number; limitKobo: number | null; termsDays: number };

/** For the order form: the customer's price on the day, and how much they already owe against their limit. */
export async function quote(businessId: string, customerId: string, day: string): Promise<Quote> {
  await connectDb();
  const customer = Types.ObjectId.isValid(customerId)
    ? await CustomerModel.findOne({ _id: customerId, businessId }, { creditLimitKobo: 1, termsDays: 1 }).lean()
    : null;
  if (!customer) throw new HttpError(404, "not_found", "That customer isn't on the list any more.");
  if (!isISODate(day)) throw new HttpError(400, "invalid_order", "Choose the delivery day.", "deliveryDate");
  const [price, owedKobo] = await Promise.all([
    priceFor(businessId, customerId, day),
    outstanding(businessId, customerId),
  ]);
  return { ...price, owedKobo, limitKobo: customer.creditLimitKobo ?? null, termsDays: customer.termsDays };
}
