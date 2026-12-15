import "server-only";

import { paystack, paystackTrouble } from "@/lib/paystack/client";

/**
 * Fowlex's own Paystack account, for what businesses pay Fowlex (the same secret key the app
 * already uses). Checkout pages, checking a payment with its card's authorization, charging a
 * saved card, and refunding a card check.
 */

/** A card Paystack can charge again, as it describes it. Never the card's number. */
export type Authorization = {
  code: string;
  reusable: boolean;
  last4: string;
  brand: string;
  expMonth: string;
  expYear: string;
  bank: string;
  channel: string;
};

/** Where a payment stands at Paystack. */
export type Verified = {
  status: string;
  /**
   * What Paystack took from the payer in all: with Paystack's fee on top when its "pass charges to
   * customer" preference is on (its checkout adds the fee; `requestedKobo` is then what was asked).
   */
  amountKobo: number;
  /** What Fowlex asked for (Paystack's `requested_amount`); null when Paystack didn't say. */
  requestedKobo?: number | null;
  feeKobo: number | null;
  paidAt: Date | null;
  channel: string | null;
  email: string | null;
  authorization: Authorization | null;
  message: string;
};

type RawAuthorization = {
  authorization_code?: string;
  reusable?: boolean;
  last4?: string;
  card_type?: string;
  brand?: string;
  exp_month?: string;
  exp_year?: string;
  bank?: string;
  channel?: string;
};
type RawTransaction = {
  status?: string;
  amount?: number;
  requested_amount?: number | null;
  fees?: number | null;
  paid_at?: string | null;
  channel?: string | null;
  gateway_response?: string;
  customer?: { email?: string };
  authorization?: RawAuthorization | null;
};

const authorizationOf = (a: RawAuthorization | null | undefined): Authorization | null =>
  a?.authorization_code
    ? {
        code: a.authorization_code,
        reusable: a.reusable === true,
        last4: a.last4 ?? "",
        brand: (a.card_type ?? a.brand ?? "").trim(),
        expMonth: a.exp_month ?? "",
        expYear: a.exp_year ?? "",
        bank: a.bank ?? "",
        channel: a.channel ?? "",
      }
    : null;

const verifiedOf = (d: RawTransaction, message = ""): Verified => ({
  status: String(d.status ?? ""),
  amountKobo: Number(d.amount ?? 0),
  requestedKobo: d.requested_amount == null ? null : Number(d.requested_amount),
  feeKobo: d.fees == null ? null : Number(d.fees),
  paidAt: d.paid_at ? new Date(d.paid_at) : null,
  channel: d.channel ?? null,
  email: d.customer?.email ?? null,
  authorization: authorizationOf(d.authorization),
  message: d.gateway_response ?? message,
});

/**
 * Paystack's checkout page for a subscription payment: card or bank transfer. The owner comes back
 * to `callbackUrl` with the reference; the payment is confirmed with `verifyPayment`, never taken
 * from the return.
 */
export async function openCheckout(input: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  channels: string[];
  metadata: Record<string, string | number>;
}) {
  const res = await paystack<{ authorization_url?: string }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: input.email,
      amount: input.amountKobo,
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: input.channels,
      metadata: input.metadata,
    },
  });
  if (!res.status || !res.data?.authorization_url) throw paystackTrouble(res, "opening a checkout");
  return res.data.authorization_url;
}

/** Where a payment stands at Paystack, with the card's authorization; null when Paystack has none. */
export async function verifyPayment(reference: string): Promise<Verified | null> {
  const res = await paystack<RawTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (res.httpStatus === 404) return null;
  if (!res.status || !res.data) throw paystackTrouble(res, "checking a payment");
  return verifiedOf(res.data, res.message);
}

/**
 * Charges a saved card (charge_authorization) with Fowlex's `reference`: Paystack refuses a
 * reference it has seen, so the same reference never charges twice. Paystack's answer is
 * returned as it stands: success, failed, or still pending (settled later by webhook).
 */
export async function chargeCard(input: {
  authorizationCode: string;
  email: string;
  amountKobo: number;
  reference: string;
  metadata: Record<string, string | number>;
}): Promise<Verified> {
  const res = await paystack<RawTransaction>("/transaction/charge_authorization", {
    method: "POST",
    body: {
      authorization_code: input.authorizationCode,
      email: input.email,
      amount: input.amountKobo,
      reference: input.reference,
      metadata: input.metadata,
    },
  });
  if (res.data) return verifiedOf(res.data, res.message);
  // A refusal about the charge itself (a duplicate reference, a card Paystack won't charge).
  if (res.httpStatus === 400) return verifiedOf({ status: "failed" }, res.message);
  throw paystackTrouble(res, "charging a saved card");
}

/** Gives back a payment: in full (a trial's card check), or `amountKobo` of it. */
export async function refundPayment(reference: string, amountKobo?: number) {
  const res = await paystack<{ status?: string }>("/refund", {
    method: "POST",
    body: { transaction: reference, ...(amountKobo && { amount: amountKobo }) },
  });
  if (!res.status) throw paystackTrouble(res, "refunding a payment");
  return true;
}
