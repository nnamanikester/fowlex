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
 * Paystack kept (amount less its fee), the business's wallet gains that less Fowlex's charge (the
 * charges' net). Fowlex's charge is the difference between the two: Fowlex's own.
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
  const leg = {
    currency: charges.currency,
    direction: "credit" as const,
    amount: charges.amount,
    category,
    ...about,
  };
  return post({
    reference,
    actor,
    session,
    legs: [
      { ...leg, wallet: platform, charge: charges.paystackFee },
      { ...leg, wallet, charge: charges.paystackFee + charges.fowlexCharge },
    ],
  });
}
