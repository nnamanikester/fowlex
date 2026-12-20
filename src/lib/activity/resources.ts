/**
 * What each kind of record is called and where it lives in the app: so an action in the audit log
 * reads as "added expense EXP-2026-0012" and opens that expense. A record that belongs to another
 * (a stock line to its item, a daily log to its batch) opens where it's seen, found from the refs
 * the audit log kept when it was written; a deleted one opens its list.
 */
export type Located = { docId: string; refs: Record<string, string>; action: string };

type Resource = {
  noun: string;
  plural: string;
  /** Where it opens; null when it has no place of its own. */
  href: (r: Located) => string | null;
  /** Where its kind is listed: where a deleted one opens. */
  list: string | null;
  /** Which record names an action that changed several: the expense, not its stock line. */
  weight: number;
};

const ref = (r: Located, field: string) => r.refs[field] ?? null;
const R = (noun: string, plural: string, list: string | null, href: Resource["href"], weight = 5): Resource => ({
  noun,
  plural,
  list,
  href,
  weight,
});
const at = (path: string) => () => path;

export const RESOURCES: Record<string, Resource> = {
  Expense: R("expense", "expenses", "/expenses", (r) => `/expenses?open=${r.docId}`, 9),
  Batch: R("batch", "batches", "/batches", (r) => `/batches/${r.docId}`, 9),
  SalesOrder: R("order", "orders", "/sales", (r) => `/sales?open=${r.docId}`, 9),
  PayrollRun: R("pay run", "pay runs", "/payroll", (r) => `/payroll/${r.docId}`, 9),
  Invoice: R("invoice", "invoices", "/invoices", (r) => `/invoices?open=${r.docId}`, 8),
  Payment: R(
    "payment",
    "payments",
    "/invoices",
    (r) => (ref(r, "invoiceId") ? `/invoices?open=${ref(r, "invoiceId")}` : null),
    8,
  ),
  Contract: R("contract", "contracts", "/contracts", (r) => `/contracts/${r.docId}`, 8),
  DailyLog: R(
    "daily log",
    "daily logs",
    "/log",
    (r) => (ref(r, "batchId") ? `/batches/${ref(r, "batchId")}?tab=logs` : null),
    7,
  ),
  HealthEvent: R(
    "health record",
    "health records",
    "/batches",
    (r) => (ref(r, "batchId") ? `/batches/${ref(r, "batchId")}?tab=health` : null),
    7,
  ),
  Advance: R(
    "salary advance",
    "salary advances",
    "/people",
    (r) => (ref(r, "employeeId") ? `/people/${ref(r, "employeeId")}` : null),
    7,
  ),
  EggSetting: R("egg setting", "egg settings", "/hatchery", at("/hatchery"), 7),
  Customer: R("customer", "customers", "/customers", (r) => `/customers/${r.docId}`, 6),
  Supplier: R("supplier", "suppliers", "/suppliers", (r) => `/suppliers/${r.docId}`, 6),
  Employee: R("staff member", "staff", "/people", (r) => `/people/${r.docId}`, 6),
  Asset: R("equipment", "equipment", "/inventory/equipment", at("/inventory/equipment"), 6),
  InventoryItem: R("stock item", "stock items", "/inventory", (r) => `/inventory/${r.docId}`, 5),
  Collection: R(
    "payment request",
    "payment requests",
    "/invoices",
    (r) => (ref(r, "invoiceId") ? `/invoices?open=${ref(r, "invoiceId")}` : null),
    5,
  ),
  House: R("house", "houses", "/settings/houses", at("/settings/houses")),
  Incubator: R("incubator", "incubators", "/hatchery", at("/hatchery")),
  RecurringExpense: R("repeating expense", "repeating expenses", "/expenses", at("/expenses")),
  ExpenseCategory: R("spending category", "spending categories", "/expenses/categories", at("/expenses/categories")),
  ContractTemplate: R("contract template", "contract templates", "/contracts", at("/contracts")),
  Attendance: R("attendance", "attendance", "/people/attendance", at("/people/attendance")),
  User: R("user", "users", "/settings/users", at("/settings/users")),
  Invite: R("invite", "invites", "/settings/users", at("/settings/users")),
  Settings: R("farm settings", "farm settings", "/settings", at("/settings")),
  Farm: R("farm", "farms", "/settings", at("/settings")),
  Scenario: R("what-if plan", "what-if plans", "/forecasts/what-if", at("/forecasts/what-if")),
  CheckedRecord: R("money check", "money checks", "/expenses/check", at("/expenses/check")),
  Payout: R(
    "transfer",
    "transfers",
    "/expenses",
    (r) => (ref(r, "expenseId") ? `/expenses?open=${ref(r, "expenseId")}` : null),
    4,
  ),
  ContractChange: R(
    "contract change",
    "contract changes",
    "/contracts",
    (r) => (ref(r, "contractId") ? `/contracts/${ref(r, "contractId")}` : null),
    3,
  ),
  StockMovement: R(
    "stock record",
    "stock records",
    "/inventory",
    (r) => (ref(r, "itemId") ? `/inventory/${ref(r, "itemId")}` : null),
    2,
  ),
  Wallet: R("wallet", "wallets", "/wallet", at("/wallet"), 4),
  BalanceEntry: R("Paystack balance entry", "Paystack balance entries", "/finance", at("/finance"), 1),
};

const FALLBACK = R("record", "records", null, () => null, 0);
export const resourceOf = (model: string) => RESOURCES[model] ?? FALLBACK;

/**
 * Bookkeeping Fowlex does on its own as people use it (noting the Paystack balance, saving a month's
 * forecast): kept in the audit log, but nothing to be told about.
 */
export const QUIET_MODELS = ["PaystackAccount", "ForecastSnapshot"];

/** Where an action opens: the record (or where it's seen), or its list once deleted. */
export function hrefOf(model: string, r: Located): string | null {
  const resource = resourceOf(model);
  if (r.action === "delete") return resource.list;
  return resource.href(r) ?? resource.list;
}
