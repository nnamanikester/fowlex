/**
 * Every email Fowlex sends, one file each: content for the layout (`../layout.ts`), a subject, a preview
 * line, a title, and blocks. Plain words, the one thing to do as a button, the numbers in a summary.
 * Each template's main link is its first: the plain-text version lists it first too.
 */
export { type Built, longDay } from "./shared";

// Sign-in and accounts
export * from "./password-reset";
export * from "./password-changed";
export * from "./email-change-code";
export * from "./email-change-notice";
export * from "./export-ready";
export * from "./confirm-email";
export * from "./team-invite";
export * from "./portal-invite";

// Customers: invoices, payments, statements, orders, contracts
export * from "./invoice-sent";
export * from "./invoice-overdue";
export * from "./payment-receipt";
export * from "./statement";
export * from "./order-confirmed";
export * from "./contract-agreed";

// Suppliers
export * from "./supplier-paid";

// The team: owners, managers, sales, finance
export * from "./approval-needed";
export * from "./expense-decided";
export * from "./contract-change-asked";
export * from "./contract-change-decided";
export * from "./contract-ending";
export * from "./new-online-order";
export * from "./payment-received-team";
export * from "./payout-failed";
export * from "./balance-funded";
export * from "./low-stock";
export * from "./hatchery-tomorrow";
export * from "./payslip";
export * from "./monthly-summary";
export * from "./weekly-summary";

// Fowlex billing: the business's own subscription
export * from "./deal-ending";
export * from "./trial-ending";
export * from "./data-deletion-scheduled";
export * from "./trial-ended";
export * from "./payment-failed";
export * from "./subscription-receipt";
export * from "./subscription-read-only";

// The wallet: two-step codes, withdrawals and the bank account
export * from "./verification-code";
export * from "./withdrawal-asked";
export * from "./wallet-funded";
export * from "./withdrawal-outcome";
export * from "./withdrawal-bank-changed";

// Help and support
export * from "./support-received";
export * from "./support-replied";
export * from "./support-arrived";

// fowlex.com
export * from "./site-enquiry";
