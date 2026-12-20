import type { FeatureKey } from "@/lib/plans/features";

/**
 * The parts of Fowlex whose use is counted (src/lib/usage): each with the plan feature it belongs to
 * (src/lib/plans/features.ts; none for the portal and help) and the API paths that make it up. A request is counted for the first
 * area whose path it starts with, so longer paths come before shorter ones that contain them.
 */
export type UsageArea = { label: string; feature: FeatureKey | null; paths: string[] };

export const USAGE_AREAS = {
  batches: { label: "Batches and houses", feature: "broilers", paths: ["/api/batches", "/api/houses", "/api/health"] },
  daily_log: { label: "Daily log", feature: "broilers", paths: ["/api/logs"] },
  inventory: { label: "Stock", feature: "stock", paths: ["/api/inventory", "/api/suppliers"] },
  expenses: {
    label: "Expenses",
    feature: "expenses",
    paths: ["/api/expenses", "/api/expense-categories", "/api/assets", "/api/money-check"],
  },
  recurring: { label: "Recurring expenses", feature: "recurring", paths: ["/api/recurring"] },
  sales: { label: "Sales", feature: "sales", paths: ["/api/sales", "/api/shop"] },
  customers: { label: "Customers", feature: "sales", paths: ["/api/customers"] },
  invoices: { label: "Invoices", feature: "invoices", paths: ["/api/invoices"] },
  online_payments: {
    label: "Online payments and wallet",
    feature: "online_payments",
    paths: ["/api/collections", "/api/wallet", "/api/payouts", "/api/payments"],
  },
  contracts: { label: "Contracts", feature: "contracts", paths: ["/api/contracts", "/api/contract-templates"] },
  payroll: {
    label: "Payroll and people",
    feature: "payroll",
    paths: ["/api/payroll", "/api/employees", "/api/attendance", "/api/advances"],
  },
  reports: { label: "Reports", feature: "reports", paths: ["/api/reports"] },
  forecasts: { label: "Forecasts and what-if", feature: "analytics", paths: ["/api/forecasts"] },
  hatchery: { label: "Hatchery", feature: "hatchery", paths: ["/api/hatchery", "/api/incubators"] },
  // Not plan features, but worth knowing about.
  portal: { label: "Customer portal", feature: null, paths: ["/api/portal"] },
  help: { label: "Help centre", feature: null, paths: ["/api/help"] },
} as const satisfies Record<string, UsageArea>;

export type UsageAreaKey = keyof typeof USAGE_AREAS;
export const USAGE_AREA_KEYS = Object.keys(USAGE_AREAS) as UsageAreaKey[];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The area an API path belongs to, or null when it isn't one that's counted (sign-in, settings…). */
export function areaOf(path: string): UsageAreaKey | null {
  for (const key of USAGE_AREA_KEYS) if (USAGE_AREAS[key].paths.some((p) => under(path, p))) return key;
  return null;
}
