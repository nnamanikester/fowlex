import "server-only";

import { cache } from "react";
import { Types } from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { listContracts } from "@/lib/contracts/service";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { getInvoice, invoicePdf, listInvoices } from "@/lib/invoices/service";
import { listPayments } from "@/lib/payments/service";
import { listOrders } from "@/lib/sales/service";
import { readSettings } from "@/lib/settings/service";
import { statementPdf } from "@/lib/statements/service";
import type { DateRange } from "@/lib/dates";
import { appNameOf, farmBankOf } from "@/lib/settings/rules";
import { CustomerModel } from "@/models/customer";

/**
 * The customer a portal login sees, or a refusal: only customers, and only the customer their
 * invite linked them to. Everything else in the portal goes through this, so a customer only ever
 * sees their own.
 */
export async function portalCustomer(user: CurrentUser) {
  if (user.role !== "customer") throw new HttpError(403, "forbidden", "The portal is for customers.");
  await connectDb();
  const customer = await CustomerModel.findOne({ businessId: user.businessId, userId: user.id }).lean();
  if (!customer)
    throw new HttpError(
      404,
      "no_customer",
      "Your login isn't linked to a customer yet. Ask the farm to invite you again.",
    );
  return customer;
}

/** The customer's own portal login, once a request however many parts ask (React's cache). */
const customerOf = cache((user: CurrentUser) => portalCustomer(user));

/** The farm they buy from: its name, and how to reach and pay it. */
export async function portalFarm(user: CurrentUser) {
  await customerOf(user);
  const settings = await readSettings(user.businessId);
  return {
    name: appNameOf(settings),
    phone: settings.phone,
    email: settings.email,
    bank: farmBankOf(settings),
  };
}

/** Their invoices (drafts are the farm's business until sent or paid on; void ones are gone), and what they owe on them. */
export const portalInvoices = cache(async (user: CurrentUser, today: string) => {
  const customer = await customerOf(user);
  const invoices = await listInvoices(user.businessId, { customerId: String(customer._id), today });
  const shown = invoices.filter((i) => i.state === "sent" || (i.state === "draft" && i.paidKobo > 0));
  return { invoices: shown, owedKobo: shown.reduce((n, i) => n + i.balanceKobo, 0) };
});

/** Their orders, but those called off. */
export async function portalOrders(user: CurrentUser) {
  const customer = await customerOf(user);
  return (await listOrders(user.businessId, { customerId: String(customer._id) })).filter(
    (o) => o.status !== "cancelled",
  );
}

/** Their contracts, but drafts. */
export async function portalContracts(user: CurrentUser, today: string) {
  const customer = await customerOf(user);
  return (await listContracts(user.businessId, { customerId: String(customer._id), today })).filter(
    (c) => c.status !== "draft",
  );
}

/**
 * Everything a customer sees on their portal page: what they owe, invoices, orders and contracts,
 * and how to pay. The page draws each as its own part (17.11) from the loaders above.
 */
export async function portalHome(user: CurrentUser, today = lagosToday()) {
  const customer = await customerOf(user);
  const [farm, { invoices, owedKobo }, orders, contracts] = await Promise.all([
    portalFarm(user),
    portalInvoices(user, today),
    portalOrders(user),
    portalContracts(user, today),
  ]);
  return {
    customer: { id: String(customer._id), name: customer.name, termsDays: customer.termsDays },
    farm,
    owedKobo,
    invoices,
    orders,
    contracts,
  };
}

export type PortalHome = Awaited<ReturnType<typeof portalHome>>;

/** One of the customer's own invoices with its payments; anyone else's is "not found". */
export async function portalInvoice(user: CurrentUser, id: string, today = lagosToday()) {
  const customer = await portalCustomer(user);
  const invoice = Types.ObjectId.isValid(id) ? await getInvoice(user.businessId, id, today) : null;
  const theirs = invoice?.state === "sent" || (invoice?.state === "draft" && invoice.paidKobo > 0);
  if (!invoice || invoice.customerId !== String(customer._id) || !theirs)
    throw new HttpError(404, "not_found", "That invoice isn't here.");
  return { invoice, payments: await listPayments(user.businessId, { invoiceId: id }) };
}

export async function portalInvoicePdf(user: CurrentUser, id: string, today = lagosToday()) {
  await portalInvoice(user, id, today);
  return invoicePdf(user.businessId, id, today);
}

export async function portalStatementPdf(user: CurrentUser, range: Partial<DateRange>, today = lagosToday()) {
  const customer = await portalCustomer(user);
  return statementPdf(user.businessId, String(customer._id), range, today);
}
