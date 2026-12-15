import "server-only";

import type { ClientSession } from "mongoose";

import { type Leg, type LedgerActor, post } from "./ledger";
import { businessWallet, platformWallet } from "./service";
import type { Charges } from "@/lib/money/charges";
import { regionOfBusiness } from "@/lib/money/region";

/**
 * The postings money flows make, from the one split of their money (`chargesFor`), so the ledger
 * books exactly what was shown and receipted. 5.6–5.8 call these when the money really moves.
 */

type Common = {
  businessId: unknown;
  charges: Charges;
  reference: string;
  purpose?: string;
  counterparty?: Leg["counterparty"];
  paystack?: Leg["paystack"];
  details?: Record<string, unknown> | null;
  actor?: LedgerActor;
  session?: ClientSession;
};

/**
 * A customer's payment landed in Fowlex's Paystack for a business: the platform wallet gains what
 * Paystack kept of what was paid (the charges' total less Paystack's fee), the business's wallet
 * its net. When the customer paid Paystack's fee on top, the business's line is the bill (its
 * amount) less Fowlex's charge, so its statement reads as the bill; when the business pays the
 * fee, its line is what was paid less both charges. What's left between the two legs (Fowlex's
 * charge, and any difference between Paystack's real fee and the one the customer was asked for)
 * is Fowlex's own.
 */
export async function postPaymentLanded({
  businessId,
  charges,
  reference,
  session,
  actor,
  category = "payment",
  ...about
}: Common & { category?: "payment" | "deposit" }) {
  if (charges.kind !== "payment") throw new Error("A payment landing needs a payment's charges.");
  const region = await regionOfBusiness(businessId, session);
  // One after the other: a transaction's session takes one operation at a time.
  const platform = await platformWallet(region, { session });
  const wallet = await businessWallet(businessId, { region, session });
  const leg = { currency: charges.currency, direction: "credit" as const, category, ...about };
  const customer = charges.feePaidBy === "customer";
  return post({
    reference,
    actor,
    session,
    legs: [
      { ...leg, wallet: platform, amount: charges.total, charge: charges.paystackFee },
      customer
        ? { ...leg, wallet, amount: charges.amount, charge: charges.fowlexCharge }
        : { ...leg, wallet, amount: charges.amount, charge: charges.paystackFee + charges.fowlexCharge },
    ],
  });
}
