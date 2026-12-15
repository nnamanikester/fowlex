import "server-only";

import type { PaystackResponse } from "./client";
import { paymentFee, withFee } from "./fees";

/**
 * A stand-in for Paystack's API, for development and the e2e suite (PAYSTACK_SIMULATE=1, never in
 * production). It answers the calls Fowlex makes the way Paystack does, with a few account numbers
 * that behave badly on purpose:
 *
 * - 0000000000: no such account.
 * - 1111111111: the bank lookup is down (Paystack trouble).
 * - any number ending 0002: the transfer fails at the bank.
 * - at the test bank (001), any number is "TEST ACCOUNT", as with Paystack's test keys.
 *
 * Like Fowlex's own Paystack, it passes its fee on to the customer at checkout ("pass charges to
 * customer", `passFees`, on unless turned off): a checkout for X charges X plus the fee, and verify
 * says `amount` (that), `requested_amount` (X) and `fees` (the difference), as Paystack does. A
 * transfer account (/charge) and a saved card (/transaction/charge_authorization) charge what they
 * were asked, Paystack's fee kept from it.
 *
 * Transfers settle at once (success or failure), and the balance starts at ₦10,000,000. Every
 * change to the balance is written to its ledger, as Paystack's /balance/ledger lists them: a paid
 * charge adds what Paystack keeps of it (the amount less its fee), a transfer takes the amount and
 * its fee, a refund takes the refund, each naming its transaction, transfer or refund (`model_row`),
 * which /transaction/:id, /transfer/:id and /refund/:id give the reference of.
 */
export const SIMULATED_BANKS = [
  { code: "001", name: "Test Bank" },
  { code: "044", name: "Access Bank" },
  { code: "023", name: "Citibank Nigeria" },
  { code: "050", name: "Ecobank Nigeria" },
  { code: "070", name: "Fidelity Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "214", name: "First City Monument Bank" },
  { code: "058", name: "Guaranty Trust Bank" },
  { code: "50211", name: "Kuda Bank" },
  { code: "50515", name: "Moniepoint MFB" },
  { code: "999992", name: "OPay Digital Services Limited (OPay)" },
  { code: "999991", name: "PalmPay" },
  { code: "076", name: "Polaris Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "032", name: "Union Bank of Nigeria" },
  { code: "033", name: "United Bank For Africa" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" },
];
const NAMES = ["ADEBAYO OGUNLESI", "CHIOMA EZE", "MUSA BELLO", "NGOZI OKAFOR", "TUNDE BAKARE", "AMINA YUSUF"];

type Transfer = {
  id: number;
  reference: string;
  transfer_code: string;
  amount: number;
  recipient: string;
  reason: string;
  status: "otp" | "pending" | "success" | "failed" | "reversed";
  fee: number;
};
/** A row of Paystack's balance ledger, as the API sends it. */
export type LedgerRow = {
  id: number;
  balance: number;
  currency: string;
  difference: number;
  reason: string;
  model_responsible: string;
  model_row: number;
  createdAt: string;
};
/** A one-off transfer account for a payment, and whether the money has come in. */
type Charge = {
  /** Paystack's id for the transaction. */
  id: number;
  reference: string;
  /** What's charged: with Paystack's fee on top when it was passed on. */
  amount: number;
  /** What was asked for, when Paystack's fee was passed on to the customer. */
  requested?: number;
  email: string;
  paid: boolean;
  expiresAt: string;
  /** Where a checkout returns the customer to. */
  callback?: string;
};
type State = {
  charges: Map<string, Charge>;
  balance: number;
  recipients: Map<string, string>;
  transfers: Map<string, Transfer>;
  otp: boolean;
  /** Paystack's fee passed on to the customer at checkout (the Dashboard's preference). */
  passFees: boolean;
  ledger: LedgerRow[];
  refunds: { id: number; reference: string; amount: number }[];
};
/** Paystack's test card, as an authorization it can charge again. */
const SIMULATED_CARD = {
  authorization_code: "AUTH_simulated",
  reusable: true,
  last4: "4081",
  card_type: "visa",
  exp_month: "12",
  exp_year: "2030",
  bank: "TEST BANK",
  channel: "card",
};
const g = globalThis as typeof globalThis & { __fowlexPaystack?: State };
const fresh = (balance: number, otp: boolean): State => ({
  charges: new Map(),
  balance,
  recipients: new Map(),
  transfers: new Map(),
  otp,
  passFees: true,
  ledger: [],
  refunds: [],
});
const state = () => (g.__fowlexPaystack ??= fresh(1_000_000_000, false));

/** Moves the balance and writes the ledger row, as Paystack does for every change. */
function move(difference: number, reason: string, model: string, row: number) {
  const s = state();
  s.balance += difference;
  s.ledger.push({
    id: s.ledger.length + 1,
    balance: s.balance,
    currency: "NGN",
    difference,
    reason,
    model_responsible: model,
    model_row: row,
    // A millisecond apart at least, so "after the last one read" never skips a row.
    createdAt: new Date(Math.max(Date.now(), Date.parse(s.ledger.at(-1)?.createdAt ?? "0") + 1)).toISOString(),
  });
}

/** Any other change to the balance, as Paystack would list it (tests: charges, refunds, payments). */
export function simulateLedger(difference: number, reason: string, model: string) {
  move(difference, reason, model, state().ledger.length + 1);
}

/** The simulator stands for a Nigerian Paystack account: its fee on a payment, in kobo. */
export const chargeFee = (amount: number) => paymentFee(amount, { countryCode: "NG", currency: "NGN" });

/** A charge the simulator holds: for its checkout page. */
export function simulatedCharge(reference: string) {
  const c = state().charges.get(reference);
  return c ? { reference: c.reference, amount: c.amount, paid: c.paid, callback: c.callback ?? "" } : null;
}

/** Paystack's fee on a charge: what was added on top when passed on, else its fee on the amount. */
const feeOf = (c: Charge) => (c.requested != null ? c.amount - c.requested : chargeFee(c.amount));

/** A charge is paid: what Paystack keeps of it (the amount less its fee) lands in the balance, once. */
function land(c: Charge) {
  if (c.paid) return;
  c.paid = true;
  move(c.amount - feeOf(c), `Payment ${c.reference}`, "Transaction", c.id);
}

/** The customer pays into a one-off transfer account (in the simulator, at once). */
export function payCharge(reference: string) {
  const c = state().charges.get(reference);
  if (!c) return false;
  land(c);
  return true;
}

/** Test money into the balance, as a top-up to the account the Paystack Dashboard shows. */
export function topUpSimulator(amountKobo: number) {
  move(amountKobo, "Balance top-up", "Topup", state().ledger.length + 1);
}

/**
 * Changes the balance, the OTP setting or whether Paystack's fee is passed on to the customer at
 * checkout, keeping recipients and transfers (as Paystack would).
 */
export function configureSimulator({
  otp,
  balance,
  passFees,
}: {
  otp?: boolean;
  balance?: number;
  passFees?: boolean;
}) {
  const s = state();
  if (otp !== undefined) s.otp = otp;
  if (passFees !== undefined) s.passFees = passFees;
  if (balance !== undefined) s.balance = balance;
}

/** Resets the simulator; `otp` makes transfers wait for an OTP (Paystack's default). */
export function resetSimulator({ otp = false, balance = 1_000_000_000 }: { otp?: boolean; balance?: number } = {}) {
  g.__fowlexPaystack = fresh(balance, otp);
}

const ok = <T>(data: T, message = "Success"): PaystackResponse<T> => ({ httpStatus: 200, status: true, message, data });
const no = <T>(httpStatus: number, message: string): PaystackResponse<T> => ({
  httpStatus,
  status: false,
  message,
  data: null,
});
// Paystack charges ₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above.
const fee = (amount: number) => (amount <= 500_000 ? 1_000 : amount <= 5_000_000 ? 2_500 : 5_000);

/** The money leaves when Paystack takes the transfer (after the OTP, if it asked for one). */
function debit(t: Transfer) {
  move(-t.amount, t.reason, "Transfer", t.id);
  move(-t.fee, "Transfer charge", "Transfer", t.id);
}

function settle(t: Transfer) {
  const account = state().recipients.get(t.recipient) ?? "";
  if (account.endsWith("0002")) {
    t.status = "failed";
    move(t.amount + t.fee, "Transfer reversal", "Transfer", t.id);
  } else t.status = "success";
}

export function simulate<T>(
  method: string,
  path: string,
  query: Record<string, string>,
  body: unknown,
): PaystackResponse<T> {
  const s = state();
  const b = (body ?? {}) as Record<string, unknown>;
  const answer = (() => {
    if (method === "GET" && path === "/bank") return ok(SIMULATED_BANKS.map((x) => ({ ...x, active: true })));
    if (method === "GET" && path === "/bank/resolve") {
      const number = query.account_number ?? "";
      if (!SIMULATED_BANKS.some((x) => x.code === query.bank_code)) return no(422, "Unknown bank code");
      if (number === "1111111111") return no(500, "An error occurred");
      if (query.bank_code === "001" && /^\d{10}$/.test(number))
        return ok({ account_number: number, account_name: "TEST ACCOUNT" });
      if (number === "0000000000" || !/^\d{10}$/.test(number)) return no(422, "Could not resolve account name");
      return ok({ account_number: number, account_name: NAMES[Number(number.at(-1)) % NAMES.length] });
    }
    if (method === "POST" && path === "/transferrecipient") {
      const code = `RCP_sim${String(b.bank_code)}${String(b.account_number)}`;
      s.recipients.set(code, String(b.account_number));
      return ok({ recipient_code: code, active: true });
    }
    if (method === "GET" && path === "/balance") return ok([{ currency: "NGN", balance: s.balance }]);
    if (method === "POST" && path === "/transfer") {
      const reference = String(b.reference ?? "");
      if (s.transfers.has(reference)) return no(400, "Transfer reference already exists");
      const amount = Number(b.amount);
      if (!s.recipients.has(String(b.recipient))) return no(400, "Recipient specified is invalid");
      if (amount + fee(amount) > s.balance) return no(400, "Your balance is not enough to fulfil this request");
      const t: Transfer = {
        id: s.transfers.size + 1,
        reference,
        transfer_code: `TRF_sim${s.transfers.size + 1}`,
        amount,
        recipient: String(b.recipient),
        reason: String(b.reason ?? ""),
        status: s.otp ? "otp" : "pending",
        fee: fee(amount),
      };
      s.transfers.set(reference, t);
      if (!s.otp) {
        debit(t);
        settle(t);
      }
      return ok(
        { ...t, status: s.otp ? "otp" : "pending" },
        s.otp ? "Transfer requires OTP to continue" : "Transfer has been queued",
      );
    }
    if (method === "POST" && path === "/transfer/finalize_transfer") {
      const t = [...s.transfers.values()].find((x) => x.transfer_code === b.transfer_code);
      if (!t || t.status !== "otp") return no(400, "Transfer is not currently awaiting OTP");
      if (b.otp !== "123456") return no(400, "Invalid OTP");
      debit(t);
      settle(t);
      return ok({ ...t, status: "pending" }, "Transfer has been queued");
    }
    if (method === "POST" && path === "/charge") {
      const reference = String(b.reference ?? "");
      const amount = Number(b.amount);
      if (!reference || !(amount > 0) || !b.email) return no(400, "Invalid charge");
      if (s.charges.has(reference)) return no(400, "Duplicate Transaction Reference");
      const expiresAt = String(
        (b.bank_transfer as { account_expires_at?: string } | undefined)?.account_expires_at ?? "",
      );
      s.charges.set(reference, {
        id: s.charges.size + 1,
        reference,
        amount,
        email: String(b.email),
        paid: false,
        expiresAt,
      });
      return ok(
        {
          status: "pending_bank_transfer",
          display_text: "Please make a transfer to the account specified",
          reference,
          amount,
          account_name: "PAYSTACK-TITAN FOWLEX",
          account_number: `99${String(s.charges.size).padStart(8, "0")}`,
          bank: { slug: "paystack-titan", name: "Paystack-Titan", id: 171 },
          account_expires_at: expiresAt,
        },
        "Charge attempted",
      );
    }
    if (method === "POST" && path === "/transaction/initialize") {
      const reference = String(b.reference ?? "");
      const amount = Number(b.amount);
      const callback = String(b.callback_url ?? "");
      if (!reference || !(amount > 0) || !b.email || !callback) return no(400, "Invalid transaction");
      if (s.charges.has(reference)) return no(400, "Duplicate Transaction Reference");
      // Paystack's fee passed on: the customer is charged what leaves the amount once it's kept.
      const passed = s.passFees ? withFee(amount, { countryCode: "NG", currency: "NGN" }) : amount;
      s.charges.set(reference, {
        id: s.charges.size + 1,
        reference,
        amount: passed,
        ...(s.passFees && { requested: amount }),
        email: String(b.email),
        paid: false,
        expiresAt: "",
        callback,
      });
      // The simulator's own checkout page, on the app's address.
      const url = `${new URL(callback).origin}/dev/paystack/checkout?reference=${encodeURIComponent(reference)}`;
      return ok(
        { authorization_url: url, access_code: `sim_${s.charges.size}`, reference },
        "Authorization URL created",
      );
    }
    const charge = /^\/transaction\/verify\/(.+)$/.exec(path);
    if (method === "GET" && charge) {
      const c = s.charges.get(decodeURIComponent(charge[1]));
      if (!c) return no(404, "Transaction reference not found");
      return ok({
        id: c.id,
        status: c.paid ? "success" : "ongoing",
        amount: c.amount,
        requested_amount: c.requested ?? c.amount,
        fees: c.paid ? feeOf(c) : null,
        paid_at: c.paid ? new Date().toISOString() : null,
        reference: c.reference,
        // A checkout (Fowlex's billing) is paid with the test card, which can be charged again.
        ...(c.paid && c.callback && { channel: "card", customer: { email: c.email }, authorization: SIMULATED_CARD }),
      });
    }
    // A saved card charged again (Fowlex's renewals): always paid, once per reference.
    if (method === "POST" && path === "/transaction/charge_authorization") {
      const reference = String(b.reference ?? "");
      const amount = Number(b.amount);
      if (s.charges.has(reference)) return no(400, "Duplicate Transaction Reference");
      const c: Charge = {
        id: s.charges.size + 1,
        reference,
        amount,
        email: String(b.email),
        paid: false,
        expiresAt: "",
      };
      s.charges.set(reference, c);
      land(c);
      return ok(
        {
          status: "success",
          amount,
          fees: chargeFee(amount),
          paid_at: new Date().toISOString(),
          reference,
          channel: "card",
          authorization: SIMULATED_CARD,
        },
        "Charge attempted",
      );
    }
    if (method === "POST" && path === "/refund") {
      const c = s.charges.get(String(b.transaction ?? ""));
      const amount = Number(b.amount ?? c?.amount ?? 0);
      if (c && amount > 0) {
        const refund = { id: s.refunds.length + 1, reference: c.reference, amount };
        s.refunds.push(refund);
        move(-amount, `Refund of ${c.reference}`, "Refund", refund.id);
      }
      return ok({ status: "pending" }, "Refund has been queued");
    }
    const fetched = /^\/(transaction|transfer|refund)\/(\d+)$/.exec(path);
    if (method === "GET" && fetched) {
      const id = Number(fetched[2]);
      const found =
        fetched[1] === "transaction"
          ? [...s.charges.values()].find((c) => c.id === id)
          : fetched[1] === "transfer"
            ? [...s.transfers.values()].find((t) => t.id === id)
            : s.refunds.find((r) => r.id === id);
      if (!found) return no(404, `${fetched[1]} not found`);
      return ok(
        fetched[1] === "refund" ? { id, transaction_reference: found.reference } : { id, reference: found.reference },
      );
    }
    if (method === "GET" && path === "/balance/ledger") {
      // Newest first, like Paystack; `from` keeps rows at or after it.
      const from = query.from ? Date.parse(query.from) : 0;
      const perPage = Number(query.perPage ?? 50);
      const page = Number(query.page ?? 1);
      const rows = s.ledger.filter((r) => Date.parse(r.createdAt) >= from).reverse();
      return {
        ...ok(rows.slice((page - 1) * perPage, page * perPage), "Balance ledger retrieved"),
        meta: { total: rows.length, page, perPage, pageCount: Math.ceil(rows.length / perPage) },
      };
    }
    const verify = /^\/transfer\/verify\/(.+)$/.exec(path);
    if (method === "GET" && verify) {
      const t = s.transfers.get(decodeURIComponent(verify[1]));
      return t ? ok({ ...t, fee_charged: t.status === "success" ? t.fee : 0 }) : no(404, "Transfer not found");
    }
    return no(404, `The simulator doesn't know ${method} ${path}`);
  })();
  return answer as PaystackResponse<T>;
}
