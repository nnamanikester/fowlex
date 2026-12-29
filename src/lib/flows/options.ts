import { can } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { getBatch, listBatches } from "@/lib/batches/service";
import { listTemplates, type TemplateView, type UsualTerms, usualTerms } from "@/lib/contracts/service";
import { listCustomers } from "@/lib/customers/service";
import type { CategoryView } from "@/lib/expenses/categories";
import { listCategories } from "@/lib/expenses/categories-service";
import { listIncubators } from "@/lib/hatchery/service";
import { listHealth } from "@/lib/health/service";
import { type HouseView, listHouses } from "@/lib/houses/service";
import { type ItemView, listItems } from "@/lib/inventory/items";
import { listLogs } from "@/lib/logs/service";
import { readSettings } from "@/lib/settings/service";
import { listSuppliers, type SupplierView } from "@/lib/suppliers/service";

/*
 * What a flow opened from anywhere (the flow host, docs/flows.md "Open any flow from anywhere")
 * starts from: what its own page would have loaded for it. Each is read fresh, for the person
 * asking and the farm they're on.
 */

/** Spend money's lists, as the Expenses page gives them. */
export type ExpenseOptions = {
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  allBatches: { id: string; code: string }[];
  hatchery: boolean;
  canWrite: boolean;
  canPay: boolean;
  canApprove: boolean;
};

export async function expenseOptions(user: CurrentUser): Promise<ExpenseOptions> {
  const [categories, suppliers, items, batches, incubators] = await Promise.all([
    listCategories(user.businessId),
    listSuppliers(user.businessId),
    user.noFarm ? [] : listItems(user.farmId),
    user.noFarm ? [] : listBatches(user.farmId),
    user.noFarm ? [] : listIncubators(user.farmId),
  ]);
  return {
    categories,
    suppliers,
    items,
    batches: batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code })),
    allBatches: batches.map((b) => ({ id: b.id, code: b.code })),
    hatchery: incubators.length > 0,
    canWrite: can(user.role, "expense.write"),
    canPay: can(user.role, "payout.send"),
    canApprove: can(user.role, "expense.approve"),
  };
}

/** Billing a customer: who can be billed (active customers), and the VAT rate when it's on. */
export type InvoiceOptions = { customers: { id: string; name: string; email: string }[]; vatRateBps: number | null };

export async function invoiceOptions(user: CurrentUser): Promise<InvoiceOptions> {
  const [customers, settings] = await Promise.all([listCustomers(user.businessId), readSettings(user.businessId)]);
  return {
    customers: customers.filter((c) => c.status === "active").map((c) => ({ id: c.id, name: c.name, email: c.email })),
    vatRateBps: settings.vatEnabled ? settings.vatRateBps : null,
  };
}

/** Writing a contract: active customers who aren't the walk-in, the templates, and the usual terms. */
export type ContractOptions = {
  customers: { id: string; name: string; termsDays: number }[];
  templates: TemplateView[];
  usual: UsualTerms | null;
};

export async function contractOptions(user: CurrentUser, customerId?: string): Promise<ContractOptions> {
  const [customers, templates, usual] = await Promise.all([
    listCustomers(user.businessId),
    listTemplates(user.businessId),
    usualTerms(user.businessId, customerId),
  ]);
  return {
    customers: customers
      .filter((c) => c.status === "active" && !c.walkIn)
      .map((c) => ({ id: c.id, name: c.name, termsDays: c.termsDays })),
    templates,
    usual,
  };
}

/**
 * Booking, editing, picking up and closing a batch (17.3: fetched when its sheet opens): the farm's
 * houses, the hatcheries chicks come from, and, for one batch, the day of its last record (a batch
 * can't be closed before it).
 */
export type BatchOptions = {
  houses: HouseView[];
  hatcheries: { id: string; name: string; chicks: boolean; payable: boolean }[];
  lastRecord: string | null;
};

export async function batchOptions(user: CurrentUser, batchId?: string): Promise<BatchOptions> {
  const one = !user.noFarm && batchId ? batchId : null;
  const [houses, suppliers, batch, logs, health] = await Promise.all([
    user.noFarm ? [] : listHouses(user.farmId),
    can(user.role, "supplier.read") ? listSuppliers(user.businessId) : [],
    one ? getBatch(user.farmId, one) : null,
    one ? listLogs(user.farmId, one) : [],
    one ? listHealth(user.farmId, one) : [],
  ]);
  return {
    houses,
    hatcheries: suppliers
      .filter((s) => !s.archived)
      .map((s) => ({ id: s.id, name: s.name, chicks: s.supplies.includes("chicks"), payable: !!s.bank })),
    lastRecord: batch
      ? [batch.placedOn, ...logs.map((l) => l.endDate ?? l.date), ...health.map((e) => e.date)].sort().at(-1)!
      : null,
  };
}

/** Each kind the host loads, with the permission that may make one. */
export const FLOW_OPTIONS = {
  batch: {
    permission: "batch.write",
    load: (user: CurrentUser, query: URLSearchParams) => batchOptions(user, query.get("batchId") ?? undefined),
  },
  expense: { permission: "expense.write", load: (user: CurrentUser) => expenseOptions(user) },
  invoice: { permission: "invoice.write", load: (user: CurrentUser) => invoiceOptions(user) },
  contract: {
    permission: "contract.write",
    load: (user: CurrentUser, query: URLSearchParams) => contractOptions(user, query.get("customerId") ?? undefined),
  },
} as const;

export type OptionsKind = keyof typeof FLOW_OPTIONS;

export function optionsKind(kind: string): OptionsKind {
  if (!(kind in FLOW_OPTIONS)) throw new HttpError(404, "not_found", "There's no such flow.");
  return kind as OptionsKind;
}
