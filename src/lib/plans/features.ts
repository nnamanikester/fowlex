/**
 * The feature catalog: every part of Fowlex a plan may include or leave out, and every limit a
 * plan sets. One list, in code. Plans (src/models/plan.ts) tick features from it by key; the app
 * checks them with requireFeature() and requireLimit() (src/lib/plans/guard.ts); the locked state
 * and the admin console show the label and description.
 *
 * Keys are stored on plans and overrides, so they never change once shipped: add new ones, never
 * rename. Kept free of server imports: the client shell reads it too.
 */
export const FEATURES = {
  broilers: {
    label: "Broilers",
    description: "Batches, the daily log and bird health, from placement to sale.",
    core: true,
  },
  stock: {
    label: "Stock",
    description: "Feed, drugs and equipment in the store, with counts and low-stock alerts.",
    core: true,
  },
  expenses: {
    label: "Expenses",
    description: "What the farm spends, with receipts and approvals.",
    core: true,
  },
  sales: {
    label: "Sales",
    description: "Customers, sales, sell now and the order link.",
    core: true,
  },
  invoices: {
    label: "Invoices",
    description: "Invoices and statements for customers, and what they owe.",
    core: true,
  },
  reports: {
    label: "Reports",
    description: "Profit and loss and the basic reports, to read or export.",
    core: true,
  },
  online_payments: {
    label: "Online payments",
    description: "Customers pay by card, bank app or transfer, and money goes out through Paystack.",
    core: false,
  },
  payroll: {
    label: "Payroll",
    description: "Monthly pay worked out and paid, with advances and attendance.",
    core: false,
  },
  contracts: {
    label: "Contracts",
    description: "Agreed prices and terms with customers, and a portal where they see what they owe.",
    core: false,
  },
  analytics: {
    label: "Analytics and forecasts",
    description: "Trends, rankings and what the coming months are likely to bring.",
    core: false,
  },
  recurring: {
    label: "Recurring expenses and budgets",
    description: "Costs that repeat every month recorded for you, and budgets to spend against.",
    core: false,
  },
  layers: {
    label: "Layers and eggs",
    description: "Laying flocks, eggs collected and egg sales.",
    core: false,
  },
  branding: {
    label: "Your own colours",
    description: "Your colours on emails, PDFs, your order and pay pages, and the customer portal.",
    core: false,
  },
  hatchery: {
    label: "Hatchery",
    description: "Eggs set, candled and hatched, incubators, and what each chick costs.",
    core: false,
  },
  what_if: {
    label: "What-if planner",
    description: "Try out plans before you commit, and see how good past forecasts were.",
    core: false,
  },
  audit_log: {
    label: "Audit log",
    description: "Who changed what and when, record by record.",
    core: false,
  },
  priority_support: {
    label: "Priority support",
    description: "Answers from the Fowlex team first, by phone and chat.",
    core: false,
  },
} as const satisfies Record<string, { label: string; description: string; core: boolean }>;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];
/** In every plan, whatever it ticks. */
export const CORE_FEATURES = FEATURE_KEYS.filter((k) => FEATURES[k].core);

/** What a plan counts. A limit of null is unlimited. */
export const LIMITS = {
  farms: { label: "Farms", description: "Farms the business runs." },
  team: { label: "Team", description: "People in the business: owners, managers and staff (not customers)." },
  houses: { label: "Houses", description: "Poultry houses across every farm." },
  active_batches: { label: "Active batches", description: "Batches growing or selling at once, across every farm." },
} as const satisfies Record<string, { label: string; description: string }>;

export type LimitKey = keyof typeof LIMITS;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];
/** A plan's limits: a number, or null for unlimited. */
export type Limits = Record<LimitKey, number | null>;
/** No limit at all. */
export const UNLIMITED: Limits = { farms: null, team: null, houses: null, active_batches: null };

export const isFeature = (key: unknown): key is FeatureKey => typeof key === "string" && key in FEATURES;
export const isLimit = (key: unknown): key is LimitKey => typeof key === "string" && key in LIMITS;

/**
 * What planAllows() is asked about: what a business may use (its entitlements, with `features`),
 * or a record that doesn't say.
 */
export type PlanHolder = object | null | undefined;

/**
 * Whether what a business may use includes `feature`. Core features are always in; anything that
 * doesn't say what it includes (no entitlements worked out) is taken to include everything.
 */
export function planAllows(holder: PlanHolder, feature: FeatureKey): boolean {
  const features = (holder as { features?: unknown } | null | undefined)?.features;
  if (FEATURES[feature].core || !Array.isArray(features)) return true;
  return features.includes(feature);
}
