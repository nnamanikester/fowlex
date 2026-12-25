// Safe for the browser: no model or database imports here.
import { type Category as ItemCategory, type ItemInput, validateItem } from "@/lib/inventory/rules";

/** What money was spent on. Phase 4 adds budgets and approvals to these. */
export const EXPENSE_CATEGORIES = [
  "feed",
  "chicks",
  "medication",
  "labour",
  "transport",
  "fuel",
  "utilities",
  "equipment",
  "repairs",
  "rent",
  "bank-charges",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  feed: "Feed",
  chicks: "Chicks",
  medication: "Drugs and vaccines",
  labour: "Labour",
  transport: "Transport",
  fuel: "Fuel",
  utilities: "Power and water",
  equipment: "Equipment",
  repairs: "Repairs",
  rent: "Rent",
  "bank-charges": "Bank charges",
  other: "Other",
};

/** The expense a stock purchase counts as, from the kind of item bought. */
export const CATEGORY_FOR_ITEM: Record<ItemCategory, ExpenseCategory> = {
  feed: "feed",
  // Eggs bought in (to fill an order) are stock like any other.
  eggs: "other",
  medication: "medication",
  vaccine: "medication",
  chicks: "chicks",
  litter: "other",
  disinfectant: "medication",
  fuel: "fuel",
  packaging: "other",
  equipment: "equipment",
  other: "other",
};

/** How it was or will be paid. */
export const PAY_METHODS = ["paystack", "cash", "transfer", "pos", "later"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<PayMethod, string> = {
  paystack: "Paystack transfer",
  cash: "Cash",
  transfer: "Bank transfer (outside Fowlex)",
  pos: "POS",
  later: "Not paid yet",
};

/** Where the money is: owed, on its way (or waiting for an OTP), paid, or a transfer that failed. */
export const PAYMENT_STATUSES = ["unpaid", "paying", "otp", "paid", "failed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Owed",
  paying: "Sending",
  otp: "Needs OTP",
  paid: "Paid",
  failed: "Transfer failed",
};

/** Whether an expense counts: approved, waiting for an owner (above the approval limit), or rejected. */
export const APPROVALS = ["approved", "pending", "rejected"] as const;
export type Approval = (typeof APPROVALS)[number];
export const APPROVAL_LABELS: Record<Approval, string> = {
  approved: "Approved",
  pending: "Waiting for approval",
  rejected: "Rejected",
};

export type Line = {
  itemId: string;
  quantity: number;
  unitCostKobo: number;
  /**
   * What the line cost in all, when it was given whole ("₦3,000 for the lot"), or a bulk line's
   * share: then `unitCostKobo` is it ÷ quantity, rounded, and the line counts at this exactly.
   */
  totalKobo?: number | null;
  /** Attached to an expense recorded first, with no price of its own: `totalKobo` is its share (bulk.ts). */
  bulk?: boolean;
  /** A stock item made with the purchase, instead of `itemId`: for buying something new. */
  newItem?: ItemInput;
};

export type ExpenseInput = {
  date: string;
  /** A built-in key (`ExpenseCategory`) or one of the farm's own. */
  category: string;
  /** What it was for; filled from the lines for a purchase. */
  description: string;
  supplierId: string | null;
  /** Who was paid when they aren't a saved supplier ("okada rider"). */
  payeeName: string;
  /** Their bank account, to pay someone who isn't a saved supplier through Paystack. */
  payeeBank: { bankCode: string; accountNumber: string; bankName?: string; accountName?: string } | null;
  batchId: string | null;
  /** Running the incubators (power, fuel for them): shared by the eggs set, never with a batch. */
  hatchery?: boolean;
  /** Stock bought. Empty for an expense that isn't stock. */
  lines: Line[];
  deliveryKobo: number;
  /** The total, for an expense without lines; worked out from the lines otherwise. */
  amountKobo: number;
  method: PayMethod;
  notes: string;
  receipt: { url: string; name: string } | null;
};

export const LIMITS = { text: 200, notes: 500, lines: 30, quantity: 10_000_000, kobo: 100_000_000_000 };

/** A line's cost: its total when given whole (or shared), else quantity × the price for one. */
export const lineTotal = (l: Pick<Line, "quantity" | "unitCostKobo" | "totalKobo">) =>
  l.totalKobo ?? Math.round(l.quantity * l.unitCostKobo);
/** A purchase's total: its lines and delivery; otherwise the amount entered. */
export const expenseTotal = (e: Pick<ExpenseInput, "lines" | "deliveryKobo" | "amountKobo">) =>
  e.lines.length ? e.lines.reduce((sum, l) => sum + lineTotal(l), 0) + e.deliveryKobo : e.amountKobo;

const money = (v: unknown, max = LIMITS.kobo) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

export function validateExpense(v: Partial<Record<keyof ExpenseInput, unknown>>, { today }: { today: string }) {
  const errors: Partial<Record<keyof ExpenseInput | `lines.${number}`, string>> = {};
  if (typeof v.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) errors.date = "Choose the day.";
  else if (v.date > today) errors.date = "That's in the future.";
  // A built-in key or the farm's own; the server checks it's on the farm's list.
  if (typeof v.category !== "string" || !/^[a-z][\w-]{0,39}$/.test(v.category))
    errors.category = "Choose what it was for.";
  if (typeof v.description !== "string" || v.description.length > LIMITS.text)
    errors.description = `Use at most ${LIMITS.text} characters.`;
  if (typeof v.payeeName !== "string" || v.payeeName.length > LIMITS.text) errors.payeeName = "Use fewer characters.";
  if (typeof v.notes !== "string" || v.notes.length > LIMITS.notes)
    errors.notes = `Keep it under ${LIMITS.notes} characters.`;
  if (!PAY_METHODS.includes(v.method as PayMethod)) errors.method = "Choose how it was paid.";

  const lines = v.lines;
  if (!Array.isArray(lines)) errors.lines = "Add what was bought.";
  else if (lines.length > LIMITS.lines) errors.lines = `Use at most ${LIMITS.lines} lines; split it in two.`;
  else
    lines.forEach((l: Partial<Line>, i) => {
      const fresh = l?.newItem && Object.values(validateItem(l.newItem))[0];
      if (l?.newItem && fresh) errors[`lines.${i}`] = fresh;
      else if (!l || (!l.newItem && (typeof l.itemId !== "string" || !l.itemId)))
        errors[`lines.${i}`] = "Choose the item.";
      else if (typeof l.quantity !== "number" || !(l.quantity > 0) || l.quantity > LIMITS.quantity)
        errors[`lines.${i}`] = "Enter how many.";
      else if (l.totalKobo !== undefined && l.totalKobo !== null && !money(l.totalKobo))
        errors[`lines.${i}`] = "Enter what it cost in all.";
      else if (!money(l.unitCostKobo)) errors[`lines.${i}`] = "Enter the price for one.";
    });
  if (!money(v.deliveryKobo)) errors.deliveryKobo = "Enter the delivery cost, or 0.";
  if (Array.isArray(lines) && !lines.length) {
    if (!money(v.amountKobo) || v.amountKobo === 0) errors.amountKobo = "Enter how much was spent.";
    if (!errors.description && !(v.description as string).trim()) errors.description = "Say what it was for.";
  }
  const bank = v.payeeBank as ExpenseInput["payeeBank"] | undefined;
  if (
    bank !== null &&
    bank !== undefined &&
    (typeof bank !== "object" || !bank.bankCode || !/^\d{10}$/.test(String(bank.accountNumber)))
  )
    errors.payeeBank = "Check the bank account.";
  if (v.method === "paystack" && !v.supplierId && !bank)
    errors.payeeBank = "Enter the bank account to pay, or choose a supplier.";
  return errors;
}

/** "20 bags Starter feed, 2 litres Disinfectant" from a purchase's lines. */
export function describeLines(lines: Line[], items: Map<string, { name: string; unit: string }>) {
  return lines
    .map((l) => {
      const item = items.get(l.itemId);
      return item
        ? `${l.quantity.toLocaleString("en-NG")} ${item.unit}${l.quantity === 1 ? "" : "s"} ${item.name}`
        : "";
    })
    .filter(Boolean)
    .join(", ")
    .slice(0, LIMITS.text);
}

/**
 * The Expenses list's columns the database can order the whole list by: stored fields only (a
 * category's or supplier's name, a batch's code and the status words are worked out, so they
 * don't). Shared by the screen and the server.
 */
export const EXPENSE_SORTS = ["date", "number", "amount", "paidOn"] as const;
export type ExpenseSort = (typeof EXPENSE_SORTS)[number];
