import { Home, ReceiptText, Tag, Warehouse } from "lucide-react";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { type SetupScreen } from "@/lib/onboarding/rules";

export type HouseRow = { id?: string; name: string; capacity: number };

/** A business name longer than this isn't put in the farm's field: it wouldn't fit. */
export const SHORT_NAME = 24;

/** What each optional screen is, for the summary at the end. */
export const SUMMARY: Partial<Record<SetupScreen, { icon: typeof Home; done: string; skipped: string }>> = {
  stock: { icon: Warehouse, done: "Stock items added", skipped: "Stock items: skipped" },
  categories: { icon: ReceiptText, done: "Expense categories chosen", skipped: "Expense categories: skipped" },
  prices: { icon: Tag, done: "Your prices saved", skipped: "Prices: skipped" },
};

/** The charges in one plain sentence, the same numbers as the summary under it. */
export function chargesHint(c: Charges) {
  const money = (minor: number) => formatMoney(minor, c.currency).replace(/\.00$/, "");
  const fee = c.paystackFee;
  return c.feePaidBy === "customer"
    ? `Customers pay Paystack's small fee on top (${money(fee)} on ₦100,000). You get ${money(c.net)}${c.fowlexCharge ? `, after Fowlex's ${money(c.fowlexCharge)}` : ""}.`
    : `Paystack keeps a small fee (${money(fee)} on ₦100,000)${c.fowlexCharge ? ` and Fowlex ${money(c.fowlexCharge)}` : ""}. You get ${money(c.net)}.`;
}
