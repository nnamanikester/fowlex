import "server-only";

import { Types } from "mongoose";

import { AGING_BANDS, type AgingBand, agingBand } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { paletteFor } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { type DateRange, isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { statement as statementTemplate } from "@/lib/emails/templates";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/payments/rules";
import { COLORS, naira, newDoc, pdfDay } from "@/lib/pdf";
import { readSettings } from "@/lib/settings/service";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";

export type StatementEntry = {
  date: string;
  kind: "invoice" | "payment";
  description: string;
  /** What they were billed (invoices) or paid (payments). */
  debitKobo: number;
  creditKobo: number;
  balanceKobo: number;
  invoiceId: string;
};

export type Statement = {
  customer: { id: string; name: string; email: string; address: string };
  range: DateRange;
  openingKobo: number;
  entries: StatementEntry[];
  closingKobo: number;
  billedKobo: number;
  paidKobo: number;
};

/** Invoices the customer has: sent ones, and a draft once money is paid on it. */
export const BILLED = { $or: [{ state: "sent" as const }, { state: "draft" as const, paidKobo: { $gt: 0 } }] };

function checkRange(range: Partial<DateRange>, today: string): DateRange {
  const from = range.from ?? "";
  const to = range.to || today;
  if (!isISODate(from) || !isISODate(to) || from > to)
    throw new HttpError(400, "invalid_range", "Choose a start date on or before the end date.", "from");
  return { from, to };
}

/**
 * A customer's statement for a range: what they owed going in, every invoice and payment in it
 * with the balance after each, and what they owe at the end. It's what the customer has been
 * sent: drafts still being checked stay off (unless money was paid on one), void invoices and
 * payments taken back don't count. Closing on today, it equals what's left on those invoices.
 */
export async function statementFor(
  businessId: string,
  customerId: string,
  range: Partial<DateRange>,
  today = lagosToday(),
): Promise<Statement> {
  await connectDb();
  const customer = Types.ObjectId.isValid(customerId)
    ? await CustomerModel.findOne({ _id: customerId, businessId }).lean()
    : null;
  if (!customer) throw new HttpError(404, "not_found", "That customer isn't on the list any more.");
  const { from, to } = checkRange(range, today);
  const [invoices, payments] = await Promise.all([
    InvoiceModel.find(
      { businessId, customerId, ...BILLED, issueDate: { $lte: to } },
      { number: 1, issueDate: 1, totalKobo: 1, dueDate: 1 },
    ).lean(),
    PaymentModel.find({ businessId, customerId, date: { $lte: to } }).lean(),
  ]);
  const numbers = new Map(invoices.map((i) => [String(i._id), i.number]));
  const before = (date: string) => date < from;
  const openingKobo =
    invoices.filter((i) => before(i.issueDate)).reduce((n, i) => n + i.totalKobo, 0) -
    payments.filter((p) => before(p.date)).reduce((n, p) => n + p.amountKobo, 0);
  const rows = [
    ...invoices
      .filter((i) => !before(i.issueDate))
      .map((i) => ({
        date: i.issueDate,
        kind: "invoice" as const,
        description: `Invoice ${i.number}, due ${pdfDay(i.dueDate)}`,
        debitKobo: i.totalKobo,
        creditKobo: 0,
        invoiceId: String(i._id),
      })),
    ...payments
      .filter((p) => !before(p.date))
      .map((p) => ({
        date: p.date,
        kind: "payment" as const,
        description: `Payment for ${numbers.get(String(p.invoiceId)) ?? "an invoice"}, ${PAYMENT_METHOD_LABELS[p.method as PaymentMethod]}${p.reference ? ` (${p.reference})` : ""}`,
        debitKobo: 0,
        creditKobo: p.amountKobo,
        invoiceId: String(p.invoiceId),
      })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === "invoice" ? -1 : 1));
  let balance = openingKobo;
  const entries = rows.map((r) => {
    balance += r.debitKobo - r.creditKobo;
    return { ...r, balanceKobo: balance };
  });
  return {
    customer: { id: String(customer._id), name: customer.name, email: customer.email, address: customer.address },
    range: { from, to },
    openingKobo,
    entries,
    closingKobo: balance,
    billedKobo: entries.reduce((n, e) => n + e.debitKobo, 0),
    paidKobo: entries.reduce((n, e) => n + e.creditKobo, 0),
  };
}

/** The statement as a PDF: the farm, the customer, the range, every line and the balances. */
export async function statementPdf(
  businessId: string,
  customerId: string,
  range: Partial<DateRange>,
  today = lagosToday(),
) {
  const s = await statementFor(businessId, customerId, range, today);
  const settings = await readSettings(businessId);
  const name = settings.businessName || "Farm";
  const doc = await newDoc({
    title: `Statement ${s.customer.name}`,
    kind: "Statement",
    reference: `${pdfDay(s.range.from)} to ${pdfDay(s.range.to)}`,
    brand: {
      name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      colours: paletteFor(settings, await entitlementsOf(businessId)),
    },
  });
  doc.parties([
    { label: "Statement for", lines: [s.customer.name, s.customer.address ?? "", s.customer.email ?? ""] },
    { label: "From", lines: [name, settings.address, settings.phone, settings.email] },
  ]);
  doc.facts([
    { label: "Owed at the start", value: naira(s.openingKobo) },
    { label: "Invoiced", value: naira(s.billedKobo) },
    { label: "Paid", value: naira(s.paidKobo) },
    { label: "Owed now", value: naira(s.closingKobo), strong: true },
  ]);
  const muted = (text: string) => ({ text, color: COLORS.muted });
  doc.table({
    columns: [
      { header: "Date", width: 72 },
      { header: "Details" },
      { header: "Invoiced", width: 80, align: "right" },
      { header: "Paid", width: 76, align: "right" },
      { header: "Balance", width: 84, align: "right" },
    ],
    rows: [
      [muted(pdfDay(s.range.from)), muted("Owed at the start"), "", "", naira(s.openingKobo)],
      ...s.entries.map((e) => [
        pdfDay(e.date),
        e.description,
        e.debitKobo ? naira(e.debitKobo) : "",
        e.creditKobo ? naira(e.creditKobo) : "",
        naira(e.balanceKobo),
      ]),
    ],
    size: 9,
  });
  doc.due(s.closingKobo > 0 ? "Owed now" : "Nothing owed", naira(s.closingKobo), {
    note: `on ${pdfDay(s.range.to)}`,
  });
  if (s.closingKobo > 0 && settings.bankName && settings.accountNumber)
    doc.note("How to pay", [
      `Transfer to ${settings.accountName || name}, ${settings.bankName} ${settings.accountNumber}.`,
      "Use the invoice numbers as the reference, so we can match your payment.",
    ]);
  const bytes = await doc.save(`${name} · Statement for ${s.customer.name}`);
  return {
    statement: s,
    bytes,
    filename: `Statement ${s.customer.name} ${s.range.from} to ${s.range.to}.pdf`.replace(/[^\w .-]/g, ""),
  };
}

/** Emails a customer their statement as a PDF. */
export async function emailStatement(
  actor: CurrentUser,
  customerId: string,
  range: Partial<DateRange>,
  today = lagosToday(),
) {
  const { statement, bytes, filename } = await statementPdf(actor.businessId, customerId, range, today);
  const to = statement.customer.email;
  if (!to)
    throw new HttpError(409, "no_email", `Add ${statement.customer.name}'s email on their page to send statements.`);
  const brand = await farmBrand(actor.businessId);
  await sendTemplate(
    actor.businessId,
    to,
    statementTemplate({
      customer: statement.customer.name,
      farm: brand.name,
      from: statement.range.from,
      to: statement.range.to,
      openingKobo: statement.openingKobo,
      billedKobo: statement.billedKobo,
      paidKobo: statement.paidKobo,
      closingKobo: statement.closingKobo,
    }),
    { attachments: [{ filename, content: Buffer.from(bytes).toString("base64") }] },
  );
  return { to };
}

export type AgingRow = {
  customerId: string;
  name: string;
  bands: Record<AgingBand, number>;
  totalKobo: number;
  invoices: number;
};
export type Aging = { rows: AgingRow[]; bands: Record<AgingBand, number>; totalKobo: number };

const zero = () => Object.fromEntries(AGING_BANDS.map((b) => [b, 0])) as Record<AgingBand, number>;

/**
 * Who owes what, and how late: what's left on every invoice that isn't void or paid, grouped by
 * days past its due date, per customer and in all. Biggest debts first.
 */
export async function aging(businessId: string, today = lagosToday()): Promise<Aging> {
  await connectDb();
  const invoices = await InvoiceModel.find(
    { businessId, state: { $ne: "void" }, $expr: { $gt: ["$totalKobo", "$paidKobo"] } },
    { customerId: 1, totalKobo: 1, paidKobo: 1, dueDate: 1 },
  ).lean();
  const customers = await CustomerModel.find(
    { businessId, _id: { $in: invoices.map((i) => i.customerId) } },
    { name: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const names = new Map(customers.map((c) => [String(c._id), c.name]));
  const rows = new Map<string, AgingRow>();
  const bands = zero();
  for (const i of invoices) {
    const id = String(i.customerId);
    const row = rows.get(id) ?? {
      customerId: id,
      name: names.get(id) ?? "A removed customer",
      bands: zero(),
      totalKobo: 0,
      invoices: 0,
    };
    const left = i.totalKobo - i.paidKobo;
    const band = agingBand(i.dueDate, today);
    row.bands[band] += left;
    row.totalKobo += left;
    row.invoices += 1;
    bands[band] += left;
    rows.set(id, row);
  }
  const list = [...rows.values()].sort((a, b) => b.totalKobo - a.totalKobo || a.name.localeCompare(b.name));
  return { rows: list, bands, totalKobo: list.reduce((n, r) => n + r.totalKobo, 0) };
}
