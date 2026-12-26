/**
 * The help centre's fixed lists, in code: the categories guides are grouped by, and the screens a
 * guide can explain (a page by its path, a sheet by `sheet:<name>`), for the "How this works" link
 * (src/components/help/help-link.tsx). Guides themselves are written in the admin console
 * (src/models/help-article.ts). Kept free of server imports: the app and the console read it too.
 */
import type { Role } from "@/lib/auth/permissions";

export const HELP_CATEGORIES = {
  "getting-started": { label: "Getting started", about: "Setting up your farm and your first batch." },
  "daily-log": { label: "Daily log", about: "Recording deaths, feed and weight, and the birds' health." },
  stock: { label: "Feed and stock", about: "The store: feed, drugs, counts and suppliers." },
  selling: { label: "Selling", about: "Sell now, orders, customers and prices." },
  invoices: { label: "Invoices", about: "Invoices, getting paid and the customer portal." },
  payments: { label: "Payments and wallet", about: "Online payments, the wallet and withdrawals." },
  payroll: { label: "Payroll", about: "Paying your staff, advances and attendance." },
  reports: { label: "Money and reports", about: "Expenses, profit and loss, reports and forecasts." },
  billing: { label: "Billing", about: "Your Fowlex plan and paying for it." },
  team: { label: "Team", about: "Inviting people and what each role can do." },
  settings: { label: "Settings", about: "Your business, farms, houses and brand." },
} as const;

export type HelpCategory = keyof typeof HELP_CATEGORIES;
export const HELP_CATEGORY_KEYS = Object.keys(HELP_CATEGORIES) as HelpCategory[];

/**
 * The screens a guide can explain. Pages are their path (the sidebar's, src/components/shell/nav.ts,
 * and a few deeper ones); sheets are `sheet:<name>`. Stored on guides, so keys never change once
 * shipped: add new ones, never rename.
 */
export const HELP_SCREENS = {
  "/": "Overview",
  "/today": "Today",
  "/batches": "Batches",
  "/log": "Daily log",
  "/inventory": "Inventory",
  "/inventory/count": "Count the store",
  "/hatchery": "Hatchery",
  "/suppliers": "Suppliers",
  "/customers": "Customers",
  "/contracts": "Contracts",
  "/sales": "Sales",
  "/invoices": "Invoices",
  "/finance": "Finance",
  "/wallet": "Wallet",
  "/expenses": "Expenses",
  "/reports": "Reports",
  "/forecasts": "Forecasts",
  "/people": "People",
  "/payroll": "Payroll",
  "/settings": "Settings",
  "/settings/users": "Users",
  "/settings/billing": "Billing",
  "sheet:book-batch": "Book a batch (sheet)",
  "sheet:sell-now": "Sell now (sheet)",
  "sheet:order": "New order (sheet)",
  "sheet:new-invoice": "New invoice (sheet)",
  "sheet:customer": "Add a customer (sheet)",
  "sheet:supplier": "Add a supplier (sheet)",
  "sheet:contract": "Write a contract (sheet)",
  "sheet:payment": "Record a payment (sheet)",
  "sheet:expense": "Record an expense (sheet)",
  "sheet:pay-run": "Pay run (sheet)",
  "sheet:withdraw": "Withdraw (sheet)",
  "sheet:health": "Vaccines and medicine (sheet)",
  "sheet:add-person": "Add someone (sheet)",
  "sheet:advance": "Give an advance (sheet)",
  "sheet:chicks-in": "Chicks go in (sheet)",
  "sheet:pick-up": "Chicks picked up (sheet)",
  "sheet:close-batch": "Close a batch (sheet)",
  "sheet:set-eggs": "Set eggs (sheet)",
  "sheet:candle": "Candle eggs (sheet)",
  "sheet:move-eggs": "Move eggs to the hatcher (sheet)",
  "sheet:hatch": "Hatch day (sheet)",
  "sheet:add-item": "Add an item (sheet)",
  "sheet:stock-count": "Count one item (sheet)",
  "sheet:stock-use": "Record what was used (sheet)",
  "sheet:stock-move": "Move to another farm (sheet)",
  "sheet:count-check": "Check a store count (sheet)",
  "sheet:equipment": "Buy equipment (sheet)",
  "sheet:equipment-sold": "Equipment sold or scrapped (sheet)",
  "sheet:farm": "Add a farm (sheet)",
  "sheet:house": "Add a house (sheet)",
  "sheet:invite": "Invite someone (sheet)",
  "sheet:top-up": "Top up the wallet (sheet)",
} as const;

export type HelpScreen = keyof typeof HELP_SCREENS;
export const HELP_SCREEN_KEYS = Object.keys(HELP_SCREENS) as HelpScreen[];
export const isHelpScreen = (key: string): key is HelpScreen => key in HELP_SCREENS;

/** Who a guide is for: everyone (empty), or these roles. Customers use the portal, not the help centre. */
export const HELP_ROLES = ["owner", "manager", "finance", "sales", "staff"] as const satisfies readonly Role[];
export type HelpRole = (typeof HELP_ROLES)[number];

/** Whether someone in `role` sees a guide meant for `roles` (empty: everyone). */
export const forRole = (roles: readonly string[] | null | undefined, role: string) =>
  !roles?.length || roles.includes(role);

/** A guide as it's seeded (src/lib/migrations/2026-12-28-help-guides.ts) and written in the console. */
export type GuideInput = {
  slug: string;
  title: string;
  summary: string;
  category: HelpCategory;
  /** Markdown: headings, lists, bold, links (https or in the app), images, and one `> Tip:` box. */
  body: string;
  /** Farmers' own words for it ("bags", "drugs", "cash"), for search. */
  keywords: string[];
  /** The screens it explains (HELP_SCREENS). */
  pages: HelpScreen[];
  /** Empty: everyone. */
  roles: HelpRole[];
  /** Its place in its category, and on the help home's "Popular" when `popular`. */
  order: number;
  popular?: boolean;
};
