import "server-only";

import { Types } from "mongoose";

import { LATE_BANDS, type LateBand, lateBand } from "./rules";
import { listInvoices } from "./service";
import { monthIn, type PeriodRange } from "@/lib/analytics/period";
import { daysBetween } from "@/lib/batches/rules";
import { connectDb } from "@/lib/db";
import { CollectionModel } from "@/models/collection";
import { PaymentModel } from "@/models/payment";

export type InvoiceTotals = {
  /** Billed in the period: invoices issued (sent, or a draft already paid towards), void ones aside. */
  billedKobo: number;
  billed: number;
  /** Collected: payments recorded in the period, whatever invoice they're on. */
  collectedKobo: number;
  /** Of what was billed in the period, the share paid so far (%); null with nothing billed. */
  collectionRate: number | null;
  /** Days from issue to the payment that cleared it, for invoices cleared in the period. */
  daysToPay: number | null;
};

export type InvoiceAnalytics = InvoiceTotals & {
  previous: InvoiceTotals;
  months: { month: string; billedKobo: number; collectedKobo: number }[];
  /** Still to pay on every live invoice, and the part past its due date by how late. */
  owedKobo: number;
  overdueKobo: number;
  overdue: number;
  late: Record<LateBand, number>;
  /** Transfer accounts (and checkouts) made for invoices in the period: paid, waiting or expired. */
  collections: Record<"paid" | "waiting" | "expired", { count: number; kobo: number }>;
};

const BILLED = new Set(["sent", "part-paid", "paid", "overdue"]);
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export async function invoiceAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<InvoiceAnalytics> {
  await connectDb();
  const business = new Types.ObjectId(businessId);
  const [invoices, payments, collections] = await Promise.all([
    listInvoices(businessId, { today }),
    PaymentModel.find({ businessId, deletedAt: null }, { invoiceId: 1, amountKobo: 1, date: 1 }).lean(),
    CollectionModel.aggregate<{ _id: string; count: number; kobo: number }>([
      {
        $match: {
          businessId: business,
          deletedAt: null,
          // Lagos days, the period's last one included: a past period stops where it ends.
          createdAt: {
            $gte: new Date(`${period.from}T00:00:00+01:00`),
            $lt: new Date(Date.parse(`${period.to}T00:00:00+01:00`) + 86_400_000),
          },
        },
      },
      { $group: { _id: "$status", count: { $sum: 1 }, kobo: { $sum: "$amountKobo" } } },
    ]),
  ]);
  // A draft counts once something's paid on it, as in the profit and loss.
  const billed = invoices.filter((i) => BILLED.has(i.status) || (i.status === "draft" && i.paidKobo > 0));
  const lastPaid = new Map<string, string>();
  for (const p of payments) {
    const id = String(p.invoiceId);
    if ((lastPaid.get(id) ?? "") < p.date) lastPaid.set(id, p.date);
  }
  const totals = (from: string, to: string): InvoiceTotals => {
    const issued = billed.filter((i) => i.issueDate >= from && i.issueDate <= to);
    const billedKobo = issued.reduce((n, i) => n + i.totalKobo, 0);
    const cleared = invoices.filter((i) => {
      const last = lastPaid.get(i.id);
      return i.status === "paid" && !!last && last >= from && last <= to;
    });
    return {
      billedKobo,
      billed: issued.length,
      collectedKobo: payments.filter((p) => p.date >= from && p.date <= to).reduce((n, p) => n + p.amountKobo, 0),
      collectionRate: billedKobo
        ? Math.round((issued.reduce((n, i) => n + i.paidKobo, 0) / billedKobo) * 1000) / 10
        : null,
      daysToPay: mean(cleared.map((i) => Math.max(0, daysBetween(i.issueDate, lastPaid.get(i.id)!)))),
    };
  };

  const live = invoices.filter((i) => i.status !== "paid" && i.status !== "void" && i.balanceKobo > 0);
  const late = live.filter((i) => i.state === "sent" && i.dueDate < today);
  const bands = Object.fromEntries(LATE_BANDS.map((b) => [b, 0])) as Record<LateBand, number>;
  for (const i of late) bands[lateBand(daysBetween(i.dueDate, today))] += i.balanceKobo;
  const of = (s: string) => collections.find((c) => c._id === s) ?? { count: 0, kobo: 0 };

  return {
    ...totals(period.from, period.to),
    previous: totals(period.previous.from, period.previous.to),
    months: period.months.map((month) => {
      const r = monthIn(period, month);
      const t = totals(r.from, r.to);
      return { month, billedKobo: t.billedKobo, collectedKobo: t.collectedKobo };
    }),
    owedKobo: live.reduce((n, i) => n + i.balanceKobo, 0),
    overdueKobo: late.reduce((n, i) => n + i.balanceKobo, 0),
    overdue: late.length,
    late: bands,
    collections: {
      paid: { count: of("paid").count, kobo: of("paid").kobo },
      waiting: { count: of("waiting").count, kobo: of("waiting").kobo },
      expired: { count: of("expired").count, kobo: of("expired").kobo },
    },
  };
}
