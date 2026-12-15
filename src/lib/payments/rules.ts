// Safe for the browser: no model or database imports here.

/**
 * How a customer paid: by bank transfer to the farm's own account, in cash, at the farm's POS
 * terminal (recorded by hand), or online through Paystack into the business's wallet.
 */
export const PAYMENT_METHODS = ["bank-transfer", "cash", "pos", "paystack"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  "bank-transfer": "Bank transfer",
  cash: "Cash",
  pos: "POS",
  paystack: "Paystack",
};
