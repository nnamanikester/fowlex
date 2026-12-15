import "server-only";

import type { ClientSession } from "mongoose";

import { debit, hold, type Leg, release, reverse, settle } from "./ledger";
import { available, businessWallet, platformWallet } from "./service";
import { HttpError } from "@/lib/auth/guard";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { regionOfBusiness } from "@/lib/money/region";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * Money out of a business's wallet to someone's bank (a supplier, an expense, a person's pay),
 * through Paystack, in the ledger's order:
 *
 * 1. `holdPayout`: the total (amount + Paystack's transfer fee + Fowlex's charge, as shown before
 *    confirming) is held on the business's wallet as a processing payout line, in the same
 *    transaction that saves the payout, before Paystack is asked. Not enough available: refused,
 *    and nothing is sent.
 * 2. Paystack is asked to send it (the payout's reference is the idempotency key: Paystack never
 *    sends one reference twice).
 * 3. `payoutSent` when Paystack confirms: the hold is settled (the money leaves the wallet) and the
 *    platform wallet is debited what really left Paystack (the amount, plus Paystack's actual
 *    fee), in one transaction with the payout's own status.
 *    `payoutUndone` when it fails before landing: the hold is released, the money is available
 *    again; when the bank sends it back after it landed: both lines are reversed.
 *
 * A payout Paystack never answered stays held until the job asks Paystack (verify by reference)
 * and settles or releases it: no money goes missing either way.
 */

type PayoutRef = {
  businessId: unknown;
  reference: string;
  amountKobo: number;
  walletTxId?: unknown;
};

/** Says "not enough" in money, not minor units: what's needed and what can be spent. */
async function enough(businessId: unknown, charges: Charges, session: ClientSession) {
  const wallet = await businessWallet(businessId, { session });
  if (available(wallet) >= charges.total) return wallet;
  const money = (m: number) => formatMoney(m, charges.currency);
  throw new HttpError(
    409,
    "insufficient_funds",
    `There isn't enough in the wallet: ${money(charges.total)} needed with the charges, ${money(available(wallet))} available. Top up the wallet, then try again.`,
  );
}

/**
 * Holds a payout's total on the business's wallet (step 1), in `session`: the transaction that
 * saves the payout. The line to settle or release later.
 */
export async function holdPayout({
  businessId,
  reference,
  charges,
  purpose,
  counterparty,
  details,
  category = "payout",
  session,
}: {
  businessId: unknown;
  reference: string;
  charges: Charges;
  purpose: string;
  counterparty?: Leg["counterparty"];
  details?: Record<string, unknown> | null;
  /** A payout to someone, or (5.8) the owner withdrawing to their own bank. */
  category?: "payout" | "withdrawal";
  session: ClientSession;
}) {
  if (charges.kind !== "payout") throw new Error("A payout is held by a payout's charges.");
  const wallet = await enough(businessId, charges, session);
  return hold(
    wallet,
    {
      currency: charges.currency,
      amount: charges.amount,
      charge: charges.paystackFee + charges.fowlexCharge,
      category,
      purpose: purpose.slice(0, 300),
      counterparty,
      paystack: { reference },
      details: {
        ...details,
        paystackFee: charges.paystackFee,
        fowlexCharge: charges.fowlexCharge,
      },
    },
    { reference, session },
  );
}

async function lineOf(p: PayoutRef, session: ClientSession) {
  if (!p.walletTxId) return null;
  return WalletTransactionModel.findOne({ _id: String(p.walletTxId) })
    .setOptions(ALL_BUSINESSES)
    .session(session)
    .lean<WalletTransactionDoc>();
}

/**
 * Paystack sent it (step 3): the hold settles and the platform wallet gives up what really left
 * Paystack (the amount and Paystack's actual fee; the schedule's when it didn't say), in
 * `session`. A payout from before wallets (no line) moves nothing. Safe to call again: a settled
 * line isn't settled twice.
 */
export async function payoutSent(
  p: PayoutRef,
  {
    feeKobo,
    transferCode,
    transferId,
    session,
  }: {
    feeKobo: number;
    transferCode?: string | null;
    transferId?: string | null;
    session: ClientSession;
  },
) {
  const line = await lineOf(p, session);
  if (!line || line.status !== "processing") return false;
  const ids = { reference: p.reference, transferCode: transferCode ?? null, transferId: transferId ?? null };
  await settle(line._id, { paystack: ids, session });
  const fee = feeKobo > 0 ? feeKobo : Number((line.details as { paystackFee?: number } | null)?.paystackFee ?? 0);
  const platform = await platformWallet(await regionOfBusiness(p.businessId, session), {
    mode: line.mode,
    session,
  });
  await debit(
    platform,
    {
      currency: line.currency,
      amount: p.amountKobo,
      charge: fee,
      category: line.category,
      purpose: line.purpose,
      counterparty: line.counterparty
        ? { ...line.counterparty, businessId: p.businessId }
        : { businessId: p.businessId },
      paystack: ids,
      details: { businessTxId: String(line._id), feeFrom: feeKobo > 0 ? "paystack" : "schedule" },
    },
    { reference: p.reference, session },
  );
  return true;
}

/**
 * The transfer didn't go, or came back (in `session`): a hold not yet settled is released (the
 * money is available again); a payout that had landed and was returned is reversed on both
 * wallets (the business gets back all it paid, the platform what left Paystack). Once only.
 */
export async function payoutUndone(p: PayoutRef, { failure, session }: { failure: string; session: ClientSession }) {
  const line = await lineOf(p, session);
  if (!line) return false;
  if (line.status === "processing") {
    await release(line._id, { failure: failure.slice(0, 300), session });
    return true;
  }
  if (line.status !== "success") return false;
  const purpose = `Returned: ${line.purpose}`.slice(0, 300);
  await reverse(line._id, { purpose, session });
  const platformLine = await WalletTransactionModel.findOne({
    reference: p.reference,
    ownerType: "platform",
    status: "success",
  })
    .setOptions(ALL_BUSINESSES)
    .session(session)
    .lean<WalletTransactionDoc>();
  if (platformLine) await reverse(platformLine._id, { purpose, session });
  return true;
}
