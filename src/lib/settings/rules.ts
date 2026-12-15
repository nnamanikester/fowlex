/**
 * What settings may hold, shared by the form (Yup mirrors it) and the server. Money is in kobo.
 */
export const PREFIX = /^[A-Z0-9]{1,6}$/;
export const ACCOUNT_NUMBER = /^\d{10}$/; // A NUBAN.

/** "INV-2026-0007": prefix, the Lagos year, the number padded to four digits. */
export function formatInvoiceNumber(prefix: string, year: string | number, n: number) {
  return `${prefix}-${year}-${String(n).padStart(4, "0")}`;
}

export type SettingsInput = {
  /** The registered name: on invoices, receipts, statements, payslips, contracts and reports. */
  businessName: string;
  /** What the farm goes by everywhere else (the app, the order link, the portal, emails); empty: the business name. */
  appName: string;
  address: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  paymentTermsDays: number;
  vatEnabled: boolean;
  remindOverdue: boolean;
  vatRateBps: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  expenseApprovalLimitKobo: number;
  defaultPricePerKgKobo: number | null;
  stockingDensity: number;
  houseRestDays: number;
};

const int = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v);

type Names = { appName?: string | null; businessName?: string | null };

/**
 * The registered name, on its papers: the one in settings, else `fallback`, the business's own name
 * (what it signed up as). New businesses start with none set.
 */
export const businessNameOf = (s: Names, fallback = "") => s.businessName?.trim() || fallback.trim();

/** The name the business goes by day to day: its app name, else its business name (see businessNameOf). */
export const appNameOf = (s: Names, fallback = "") => s.appName?.trim() || businessNameOf(s, fallback);

/** The farm's own bank account, for customers paying it directly. */
export type FarmBank = { bankName: string; accountNumber: string; accountName: string };

/**
 * The bank account customers pay the farm directly into, from Settings: shown on its invoices, pay
 * page and portal. Null until the bank and account number are both set; the account name falls
 * back to the business's name.
 */
export function farmBankOf(
  s: Names & { bankName?: string | null; accountNumber?: string | null; accountName?: string | null },
): FarmBank | null {
  if (!s.bankName?.trim() || !s.accountNumber?.trim()) return null;
  return {
    bankName: s.bankName.trim(),
    accountNumber: s.accountNumber.trim(),
    accountName: s.accountName?.trim() || businessNameOf(s),
  };
}

/** Checks a full settings form. Returns field → message for anything wrong; empty when fine. */
export function validateSettings(input: Partial<Record<keyof SettingsInput, unknown>>) {
  const errors: Partial<Record<keyof SettingsInput, string>> = {};
  const text = (key: keyof SettingsInput, max: number, required = false) => {
    const v = input[key];
    if (typeof v !== "string") errors[key] = "Enter text.";
    else if (required && !v.trim()) errors[key] = "This can't be empty.";
    else if (v.length > max) errors[key] = `Use at most ${max} characters.`;
  };
  text("businessName", 120, true);
  if (input.appName !== undefined && input.appName !== null) text("appName", 60);
  text("address", 300);
  text("phone", 30);
  text("email", 200);
  text("bankName", 80);
  text("accountName", 120);

  if (typeof input.email === "string" && input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))
    errors.email = "Enter a valid email.";
  if (typeof input.invoicePrefix !== "string" || !PREFIX.test(input.invoicePrefix))
    errors.invoicePrefix = "Use 1 to 6 capital letters or digits, like INV.";
  if (!int(input.nextInvoiceNumber) || (input.nextInvoiceNumber as number) < 1)
    errors.nextInvoiceNumber = "Use a whole number from 1.";
  if (
    !int(input.paymentTermsDays) ||
    (input.paymentTermsDays as number) < 0 ||
    (input.paymentTermsDays as number) > 365
  )
    errors.paymentTermsDays = "Use 0 to 365 days.";
  if (typeof input.vatEnabled !== "boolean") errors.vatEnabled = "Choose on or off.";
  if (typeof input.remindOverdue !== "boolean") errors.remindOverdue = "Choose on or off.";
  if (!int(input.vatRateBps) || (input.vatRateBps as number) < 0 || (input.vatRateBps as number) > 10_000)
    errors.vatRateBps = "Use 0% to 100%.";
  if (typeof input.accountNumber !== "string" || (input.accountNumber && !ACCOUNT_NUMBER.test(input.accountNumber)))
    errors.accountNumber = "Use the 10-digit account number.";
  if (!int(input.expenseApprovalLimitKobo) || (input.expenseApprovalLimitKobo as number) < 0)
    errors.expenseApprovalLimitKobo = "Enter an amount.";
  if (
    input.defaultPricePerKgKobo !== null &&
    (!int(input.defaultPricePerKgKobo) || (input.defaultPricePerKgKobo as number) < 0)
  )
    errors.defaultPricePerKgKobo = "Enter an amount, or leave it empty.";
  const density = input.stockingDensity as number;
  if (
    typeof density !== "number" ||
    !Number.isFinite(density) ||
    density < 1 ||
    density > 40 ||
    Math.round(density * 10) !== density * 10
  )
    errors.stockingDensity = "Use 1 to 40 birds per m², to one decimal place.";
  if (!int(input.houseRestDays) || (input.houseRestDays as number) < 0 || (input.houseRestDays as number) > 120)
    errors.houseRestDays = "Use 0 to 120 days.";
  return errors;
}
