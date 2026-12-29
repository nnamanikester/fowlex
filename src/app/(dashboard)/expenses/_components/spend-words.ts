// Safe for the browser: Spend money's words and what it keeps on the phone (spend-flow.tsx).
import type { PayMethod } from "@/lib/expenses/rules";
import { maskAccount } from "@/lib/suppliers/rules";

export type Kind = "stock" | "running" | "equipment";
export type Step = "for" | "item" | "count" | "cost" | "category" | "amount" | "supplier" | "paid" | "day" | "confirm";
export type Paid = Extract<PayMethod, "paystack" | "cash" | "transfer" | "pos" | "later">;

export const NOT_SAVED = "none";
export const NEW_ITEM = "new";
/** The way and the category last chosen, kept on this phone to choose them next time. */
export const METHOD_KEY = "fowlex.spend.method";
export const CATEGORY_KEY = "fowlex.spend.category";
export const WORDS: Record<Paid, string> = {
  paystack: "paid now through Paystack",
  cash: "paid in cash",
  transfer: "paid by transfer",
  pos: "paid by POS",
  later: "still owed",
};

export const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** Paying through Paystack with no signal: it can't wait on a phone, so it's saved as owed instead. */
export const PAYSTACK_NEEDS_SIGNAL = "Needs a signal. Choose Still owed now, and pay once you're back online.";

/** A checked bank account, as Pay now with Paystack names it: "FEED MILL LTD, GTBank ••••6781". */
export const payTo = (bank: { accountName: string; bankName: string; accountNumber: string }) =>
  `${bank.accountName}, ${bank.bankName} ${maskAccount(bank.accountNumber)}`;
