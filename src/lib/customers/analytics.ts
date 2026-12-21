import "server-only";

import { Types } from "mongoose";

import { CUSTOMER_SORTS, CUSTOMER_TYPES, type CustomerType } from "./rules";
import { type CustomerFilters, customerQuery, type CustomerView, pageCustomers } from "./service";
import type { PeriodRange } from "@/lib/analytics/period";
import { connectDb } from "@/lib/db";
import { oneParam, type PageAsk, type Paged, sortParam } from "@/lib/paging";
import { type AgingBand, agingBand } from "@/lib/statements/rules";
import { aging } from "@/lib/statements/service";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { SalesOrderModel } from "@/models/sales-order";

/** A customer with what they did in the period and what they owe now. */
export type CustomerRow = CustomerView & {
  /** Invoiced in the period, net of VAT: what the profit and loss counts as income. */
  boughtKobo: number;
  orders: number;
  birds: number;
  /** Their orders' average, delivery included; null with none. */
  averageOrderKobo: number | null;
  /** Days from invoice to its last payment, on average, for invoices settled in the period. */
  daysToPay: number | null;
  owesKobo: number;
  overdueKobo: number;
  /** Their oldest debt's band, when they owe. */
  oldest: AgingBand | null;
  lastOrder: string | null;
  /** Their first invoice ever fell in the period. */
  isNew: boolean;
};

export type CustomerTotals = {
  boughtKobo: number;
  /** Customers who were invoiced in the period, new and returning. */
  buying: number;
  newCustomers: number;
  orders: number;
  averageOrderKobo: number | null;
  daysToPay: number | null;
  owesKobo: number;
  overdueKobo: number;
};

/** A customer who owes, for "Who owes, and how long". */
export type Owing = {
  id: string;
  name: string;
  owesKobo: number;
  overdueKobo: number;
  daysToPay: number | null;
  oldest: AgingBand;
};

export type CustomerAnalytics = {
  /** Customers there are, the walk-in account aside: none, and the page starts with "Add a customer". */
  customers: number;
  /** What each customer invoiced in the period bought, before VAT. */
  top: { id: string; name: string; boughtKobo: number }[];
  /** Who owes most, past due first: the first 8. */
  owing: Owing[];
  /** Sales in the period by the kind of customer. */
  byType: Record<CustomerType, number>;
  totals: CustomerTotals;
  previous: CustomerTotals;
  /** New and returning buyers each month of the period. */
  months: { month: string; newCustomers: number; returning: number; boughtKobo: number }[];
};

/** The list's own filter on what customers did: owe, owe past due, or bought in the period. */
export const CUSTOMER_SHOWS = ["owes", "overdue", "bought"] as const;
export type CustomerShow = (typeof CUSTOMER_SHOWS)[number];

type Query = Record<string, string | string[] | undefined>;

/**
 * The customer list's filters and order as the Customers screen keeps them in its address
 * (`?status=all|archived` — active when unsaid — `&type=&show=&q=&sort=&dir=`), for the screen and
 * its CSV: anything that can't be is left out, never refused.
 */
export function customerListOf(query: Query): CustomerFilters & { show?: CustomerShow } {
  const status = oneParam(query.status);
  const type = oneParam(query.type);
  const show = oneParam(query.show);
  return {
    status: status === "all" ? undefined : status === "archived" ? "archived" : "active",
    type: CUSTOMER_TYPES.includes(type as CustomerType) ? (type as CustomerType) : undefined,
    show: CUSTOMER_SHOWS.includes(show as CustomerShow) ? (show as CustomerShow) : undefined,
    q: oneParam(query.q),
    sort: sortParam(query.sort, query.dir, CUSTOMER_SORTS),
  };
}

/** Income from invoices, as the profit and loss counts it: sent, or a draft already paid towards. */
const INVOICED = { $or: [{ state: "sent" as const }, { state: "draft" as const, paidKobo: { $gt: 0 } }] };
/** What's left to pay on an invoice that isn't void. */
const UNPAID = { state: { $ne: "void" as const }, $expr: { $gt: ["$totalKobo", "$paidKobo"] } };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** What each customer bought, ordered and paid in a span, and when each first bought (all, or `ids`'). */
async function activity(businessId: string, from: string, to: string, ids?: Types.ObjectId[]) {
  const business = new Types.ObjectId(businessId);
  const only = ids ? { customerId: { $in: ids } } : {};
  const [invoices, orders, settled, firsts] = await Promise.all([
    InvoiceModel.find(
      { businessId, ...only, ...INVOICED, issueDate: { $gte: from, $lte: to } },
      { customerId: 1, totalKobo: 1, vatKobo: 1, issueDate: 1 },
    ).lean(),
    SalesOrderModel.find(
      { businessId, ...only, status: { $in: ["delivered", "invoiced"] }, deliveryDate: { $gte: from, $lte: to } },
      { customerId: 1, totalKobo: 1, lines: 1, deliveryDate: 1 },
    ).lean(),
    // Invoices paid in full, and the day the last payment came.
    PaymentModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      { $match: { businessId: business, deletedAt: null, ...only } },
      { $group: { _id: "$invoiceId", last: { $max: "$date" } } },
      { $match: { last: { $gte: from, $lte: to } } },
    ]),
    InvoiceModel.aggregate<{ _id: Types.ObjectId; first: string }>([
      { $match: { businessId: business, deletedAt: null, ...only, ...INVOICED } },
      { $group: { _id: "$customerId", first: { $min: "$issueDate" } } },
    ]),
  ]);
  const paidInvoices = await InvoiceModel.find(
    { businessId, _id: { $in: settled.map((s) => s._id) }, $expr: { $gte: ["$paidKobo", "$totalKobo"] } },
    { customerId: 1, issueDate: 1 },
  ).lean();
  const lastPaid = new Map(settled.map((s) => [String(s._id), s.last]));
  return {
    invoices,
    orders,
    paid: paidInvoices.map((i) => ({
      customerId: String(i.customerId),
      days: Math.max(0, daysBetween(i.issueDate, lastPaid.get(String(i._id))!)),
    })),
    firsts: new Map(firsts.map((f) => [String(f._id), f.first])),
  };
}

function totalsOf(
  a: Awaited<ReturnType<typeof activity>>,
  from: string,
  owes = { owes: 0, overdue: 0 },
): CustomerTotals {
  const boughtKobo = a.invoices.reduce((n, i) => n + i.totalKobo - i.vatKobo, 0);
  const buyers = new Set(a.invoices.map((i) => String(i.customerId)));
  const orderKobo = a.orders.reduce((n, o) => n + o.totalKobo, 0);
  return {
    boughtKobo,
    buying: buyers.size,
    // Everyone invoiced has a first invoice.
    newCustomers: [...buyers].filter((id) => a.firsts.get(id)! >= from).length,
    orders: a.orders.length,
    averageOrderKobo: a.orders.length ? Math.round(orderKobo / a.orders.length) : null,
    daysToPay: mean(a.paid.map((p) => p.days)),
    owesKobo: owes.owes,
    overdueKobo: owes.overdue,
  };
}

/** Overdue: past its due date and not paid in full (sent invoices, as the Overview counts them). */
const lateMatch = (businessId: string, today: string) => ({
  businessId: new Types.ObjectId(businessId),
  deletedAt: null,
  state: "sent" as const,
  dueDate: { $lt: today },
  $expr: { $gt: ["$totalKobo", "$paidKobo"] },
});

/** What each customer (all, or `ids`) owes past due. */
async function lateBy(businessId: string, today: string, ids?: Types.ObjectId[]) {
  const late = await InvoiceModel.aggregate<{ _id: Types.ObjectId; kobo: number }>([
    { $match: { ...lateMatch(businessId, today), ...(ids && { customerId: { $in: ids } }) } },
    { $group: { _id: "$customerId", kobo: { $sum: { $subtract: ["$totalKobo", "$paidKobo"] } } } },
  ]);
  return new Map(late.map((l) => [String(l._id), l.kobo]));
}

/** A debt's oldest band: a debt is in some band. */
const oldestOf = (bands: Record<AgingBand, number>) =>
  (["90+", "61-90", "31-60", "0-30"] as AgingBand[]).find((b) => bands[b] > 0)!;

const daysToPayOf = (a: Awaited<ReturnType<typeof activity>>, id: string) =>
  mean(a.paid.filter((p) => p.customerId === id).map((p) => p.days));

/**
 * How customers are buying in a period, against the period before: the totals, the top buyers, who
 * owes most, sales by kind of customer and buyers by month. Worked out from the invoices and orders
 * of the period, never by reading every customer (the list pages: `pageCustomerRows`).
 */
export async function customerAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<CustomerAnalytics> {
  await connectDb();
  const [customers, now, before, owed, lateOf] = await Promise.all([
    CustomerModel.countDocuments({ businessId, walkIn: { $ne: true } }),
    activity(businessId, period.from, period.to),
    activity(businessId, period.previous.from, period.previous.to),
    aging(businessId, today),
    lateBy(businessId, today),
  ]);
  const bought = new Map<string, number>();
  for (const i of now.invoices)
    bought.set(String(i.customerId), (bought.get(String(i.customerId)) ?? 0) + i.totalKobo - i.vatKobo);
  // The buyers' names and kinds: those invoiced in the period.
  const buyers = await CustomerModel.find({ businessId, _id: { $in: [...bought.keys()] } }, { name: 1, type: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const byType = Object.fromEntries(CUSTOMER_TYPES.map((t) => [t, 0])) as Record<CustomerType, number>;
  for (const b of buyers) byType[b.type as CustomerType] += bought.get(String(b._id))!;

  const owing = owed.rows
    .map((r): Owing => ({
      id: r.customerId,
      name: r.name,
      owesKobo: r.totalKobo,
      overdueKobo: lateOf.get(r.customerId) ?? 0,
      daysToPay: daysToPayOf(now, r.customerId),
      oldest: oldestOf(r.bands),
    }))
    .sort((a, b) => b.overdueKobo - a.overdueKobo || b.owesKobo - a.owesKobo)
    .slice(0, 8);

  const overdueAll = [...lateOf.values()].reduce((n, k) => n + k, 0);
  return {
    customers,
    top: buyers.map((b) => ({ id: String(b._id), name: b.name, boughtKobo: bought.get(String(b._id))! })),
    owing,
    byType,
    totals: totalsOf(now, period.from, { owes: owed.totalKobo, overdue: overdueAll }),
    previous: totalsOf(before, period.previous.from),
    months: period.months.map((month) => {
      const of = now.invoices.filter((i) => i.issueDate.startsWith(month));
      const buyers = new Set(of.map((i) => String(i.customerId)));
      const fresh = [...buyers].filter((id) => now.firsts.get(id)!.startsWith(month)).length;
      return {
        month,
        newCustomers: fresh,
        returning: buyers.size - fresh,
        boughtKobo: of.reduce((n, i) => n + i.totalKobo - i.vatKobo, 0),
      };
    }),
  };
}

/** The customers a "Show" filter keeps: who owes, who owes past due, or who bought in the period. */
async function shownIds(businessId: string, show: CustomerShow, period: PeriodRange, today: string) {
  const ids =
    show === "owes"
      ? await InvoiceModel.distinct("customerId", { businessId, ...UNPAID })
      : show === "overdue"
        ? await InvoiceModel.distinct("customerId", lateMatch(businessId, today))
        : await InvoiceModel.distinct("customerId", {
            businessId,
            ...INVOICED,
            issueDate: { $gte: period.from, $lte: period.to },
          });
  return ids.map(String);
}

/**
 * A page of the customer list with what each did in the period and owes now: the customers
 * filtered and paged in the database (`pageCustomers`), and the figures worked out for that page's
 * customers alone.
 */
export async function pageCustomerRows(
  businessId: string,
  { show, ...filters }: CustomerFilters & { show?: CustomerShow },
  ask: PageAsk,
  period: PeriodRange,
  today: string,
): Promise<Paged<CustomerRow>> {
  await connectDb();
  const ids = show ? await shownIds(businessId, show, period, today) : undefined;
  const page = await pageCustomers(businessId, { ...filters, ...(ids && { ids }) }, ask);
  const these = page.rows.map((c) => new Types.ObjectId(c.id));
  const [now, unpaid, lateOf, last] = await Promise.all([
    activity(businessId, period.from, period.to, these),
    InvoiceModel.find(
      { businessId, customerId: { $in: these }, ...UNPAID },
      { customerId: 1, totalKobo: 1, paidKobo: 1, dueDate: 1 },
    ).lean(),
    lateBy(businessId, today, these),
    // Last order ever, not just in the period.
    SalesOrderModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      {
        $match: {
          businessId: new Types.ObjectId(businessId),
          customerId: { $in: these },
          deletedAt: null,
          status: { $ne: "cancelled" },
        },
      },
      { $group: { _id: "$customerId", last: { $max: "$deliveryDate" } } },
    ]),
  ]);
  const lastOf = new Map(last.map((l) => [String(l._id), l.last]));
  const debts = new Map<string, { total: number; bands: Record<AgingBand, number> }>();
  for (const i of unpaid) {
    const id = String(i.customerId);
    const debt = debts.get(id) ?? { total: 0, bands: { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 } };
    debt.total += i.totalKobo - i.paidKobo;
    debt.bands[agingBand(i.dueDate, today)] += i.totalKobo - i.paidKobo;
    debts.set(id, debt);
  }
  const rows = page.rows.map((c): CustomerRow => {
    const invoices = now.invoices.filter((i) => String(i.customerId) === c.id);
    const orders = now.orders.filter((o) => String(o.customerId) === c.id);
    const debt = debts.get(c.id);
    return {
      ...c,
      boughtKobo: invoices.reduce((n, i) => n + i.totalKobo - i.vatKobo, 0),
      orders: orders.length,
      birds: orders.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.birds, 0), 0),
      averageOrderKobo: orders.length ? Math.round(orders.reduce((n, o) => n + o.totalKobo, 0) / orders.length) : null,
      daysToPay: daysToPayOf(now, c.id),
      owesKobo: debt?.total ?? 0,
      overdueKobo: lateOf.get(c.id) ?? 0,
      oldest: debt ? oldestOf(debt.bands) : null,
      lastOrder: lastOf.get(c.id) ?? null,
      isNew: invoices.length > 0 && now.firsts.get(c.id)! >= period.from,
    };
  });
  return { ...page, rows };
}

export type CustomerSums = { boughtKobo: number; orders: number; owesKobo: number };

/**
 * What every customer the filters match bought and ordered in the period, and owes now (not one
 * page): the Customers table's totals row, worked out the way each row's figures are.
 */
export async function customerSums(
  businessId: string,
  { show, ...filters }: CustomerFilters & { show?: CustomerShow },
  period: PeriodRange,
  today: string,
): Promise<CustomerSums> {
  await connectDb();
  const shown = show ? await shownIds(businessId, show, period, today) : undefined;
  const ids = (
    await CustomerModel.distinct("_id", customerQuery(businessId, { ...filters, ...(shown && { ids: shown }) }))
  ).map((id) => new Types.ObjectId(String(id)));
  const business = new Types.ObjectId(businessId);
  const mine = { businessId: business, deletedAt: null, customerId: { $in: ids } };
  const [bought, orders, owes] = await Promise.all([
    InvoiceModel.aggregate<{ n: number }>([
      { $match: { ...mine, ...INVOICED, issueDate: { $gte: period.from, $lte: period.to } } },
      { $group: { _id: null, n: { $sum: { $subtract: ["$totalKobo", "$vatKobo"] } } } },
    ]),
    SalesOrderModel.countDocuments({
      businessId,
      customerId: { $in: ids },
      status: { $in: ["delivered", "invoiced"] },
      deliveryDate: { $gte: period.from, $lte: period.to },
    }),
    InvoiceModel.aggregate<{ n: number }>([
      { $match: { ...mine, ...UNPAID } },
      { $group: { _id: null, n: { $sum: { $subtract: ["$totalKobo", "$paidKobo"] } } } },
    ]),
  ]);
  return { boughtKobo: bought[0]?.n ?? 0, orders, owesKobo: owes[0]?.n ?? 0 };
}
