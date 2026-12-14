import "server-only";

import { Types } from "mongoose";

import { listCustomers, type CustomerView } from "./service";
import type { PeriodRange } from "@/lib/analytics/period";
import { connectDb } from "@/lib/db";
import { type AgingBand } from "@/lib/statements/rules";
import { aging } from "@/lib/statements/service";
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

export type CustomerAnalytics = {
  rows: CustomerRow[];
  totals: CustomerTotals;
  previous: CustomerTotals;
  /** New and returning buyers each month of the period. */
  months: { month: string; newCustomers: number; returning: number; boughtKobo: number }[];
};

/** Income from invoices, as the profit and loss counts it: sent, or a draft already paid towards. */
const INVOICED = { $or: [{ state: "sent" as const }, { state: "draft" as const, paidKobo: { $gt: 0 } }] };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** What each customer bought, ordered and paid in a span, and when each first bought. */
async function activity(businessId: string, from: string, to: string) {
  const business = new Types.ObjectId(businessId);
  const [invoices, orders, settled, firsts] = await Promise.all([
    InvoiceModel.find(
      { businessId, ...INVOICED, issueDate: { $gte: from, $lte: to } },
      { customerId: 1, totalKobo: 1, vatKobo: 1, issueDate: 1 },
    ).lean(),
    SalesOrderModel.find(
      { businessId, status: { $in: ["delivered", "invoiced"] }, deliveryDate: { $gte: from, $lte: to } },
      { customerId: 1, totalKobo: 1, lines: 1, deliveryDate: 1 },
    ).lean(),
    // Invoices paid in full, and the day the last payment came.
    PaymentModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      { $match: { businessId: business, deletedAt: null } },
      { $group: { _id: "$invoiceId", last: { $max: "$date" } } },
      { $match: { last: { $gte: from, $lte: to } } },
    ]),
    InvoiceModel.aggregate<{ _id: Types.ObjectId; first: string }>([
      { $match: { businessId: business, deletedAt: null, ...INVOICED } },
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

export async function customerAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<CustomerAnalytics> {
  await connectDb();
  const [customers, now, before, owed] = await Promise.all([
    listCustomers(businessId),
    activity(businessId, period.from, period.to),
    activity(businessId, period.previous.from, period.previous.to),
    aging(businessId, today),
  ]);
  const owedBy = new Map(owed.rows.map((r) => [r.customerId, r]));
  // Last order ever, not just in the period.
  const last = await SalesOrderModel.aggregate<{ _id: Types.ObjectId; last: string }>([
    { $match: { businessId: new Types.ObjectId(businessId), deletedAt: null, status: { $ne: "cancelled" } } },
    { $group: { _id: "$customerId", last: { $max: "$deliveryDate" } } },
  ]);
  const lastOf = new Map(last.map((l) => [String(l._id), l.last]));
  // Overdue: past its due date and not paid in full (sent invoices, as the Overview counts them).
  const late = await InvoiceModel.aggregate<{ _id: Types.ObjectId; kobo: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(businessId),
        deletedAt: null,
        state: "sent",
        dueDate: { $lt: today },
        $expr: { $gt: ["$totalKobo", "$paidKobo"] },
      },
    },
    { $group: { _id: "$customerId", kobo: { $sum: { $subtract: ["$totalKobo", "$paidKobo"] } } } },
  ]);
  const lateOf = new Map(late.map((l) => [String(l._id), l.kobo]));

  const rows = customers.map((c): CustomerRow => {
    const invoices = now.invoices.filter((i) => String(i.customerId) === c.id);
    const orders = now.orders.filter((o) => String(o.customerId) === c.id);
    const debt = owedBy.get(c.id);
    const overdue = lateOf.get(c.id) ?? 0;
    const oldest = debt
      ? // A debt is in some band.
        (["90+", "61-90", "31-60", "0-30"] as AgingBand[]).find((b) => debt.bands[b] > 0)!
      : null;
    return {
      ...c,
      boughtKobo: invoices.reduce((n, i) => n + i.totalKobo - i.vatKobo, 0),
      orders: orders.length,
      birds: orders.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.birds, 0), 0),
      averageOrderKobo: orders.length ? Math.round(orders.reduce((n, o) => n + o.totalKobo, 0) / orders.length) : null,
      daysToPay: mean(now.paid.filter((p) => p.customerId === c.id).map((p) => p.days)),
      owesKobo: debt?.totalKobo ?? 0,
      overdueKobo: overdue,
      oldest,
      lastOrder: lastOf.get(c.id) ?? null,
      isNew: invoices.length > 0 && now.firsts.get(c.id)! >= period.from,
    };
  });

  const overdueAll = late.reduce((n, l) => n + l.kobo, 0);
  return {
    rows,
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
