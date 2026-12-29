import "server-only";

import { Types } from "mongoose";

import { invoiceTotals } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { PER_UNIT } from "@/lib/contracts/rules";
import { addDays, isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { pdfDay } from "@/lib/pdf";
import { kg, lineAmount } from "@/lib/sales/rules";
import { nextInvoiceNumber, readSettings } from "@/lib/settings/service";
import { BatchModel } from "@/models/batch";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

import { type Doc, views } from "./views";

/** "200 birds from B-2026-01 · 440 kg at ₦3,200.00 a kg" for each line of an order, and its delivery charge. */
export async function linesFor(
  businessId: string,
  orders: {
    _id: unknown;
    number: string;
    lines: {
      batchId: unknown;
      birds: number;
      weightGrams: number;
      priceKobo: number;
      pricing: "perKg" | "perBird";
      weighed?: boolean | null;
    }[];
    eggLines?: { trays: number; priceKobo: number }[];
    chickLines?: { chicks: number; priceKobo: number }[];
    deliveryKobo: number;
    deliveredOn?: string | null;
  }[],
) {
  const batchIds = orders.flatMap((o) => o.lines.map((l) => l.batchId));
  const batches = await BatchModel.find({ businessId, _id: { $in: batchIds } }, { code: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const code = new Map(batches.map((b) => [String(b._id), b.code]));
  const lines: { orderId: unknown; description: string; amountKobo: number }[] = [];
  for (const o of orders) {
    const on = o.deliveredOn ? ` on ${pdfDay(o.deliveredOn)}` : "";
    for (const l of o.lines)
      lines.push({
        orderId: o._id,
        description: `${l.birds.toLocaleString("en-NG")} birds from ${code.get(String(l.batchId)) ?? "a batch"}${
          !l.weightGrams
            ? ""
            : l.weighed === false
              ? `, about ${kg(l.weightGrams)} (not weighed yet)`
              : `, ${kg(l.weightGrams)}`
        } at ${formatNaira(l.priceKobo)} ${PER_UNIT[l.pricing]} (${o.number}${on})`,
        amountKobo: lineAmount(l),
      });
    for (const e of o.eggLines ?? [])
      lines.push({
        orderId: o._id,
        description: `${e.trays.toLocaleString("en-NG")} tray${e.trays === 1 ? "" : "s"} of eggs at ${formatNaira(e.priceKobo)} a tray (${o.number}${on})`,
        amountKobo: e.trays * e.priceKobo,
      });
    for (const c of o.chickLines ?? [])
      lines.push({
        orderId: o._id,
        description: `${c.chicks.toLocaleString("en-NG")} day-old chick${c.chicks === 1 ? "" : "s"} at ${formatNaira(c.priceKobo)} a chick (${o.number}${on})`,
        amountKobo: c.chicks * c.priceKobo,
      });
    if (o.deliveryKobo > 0)
      lines.push({ orderId: o._id, description: `Delivery (${o.number})`, amountKobo: o.deliveryKobo });
  }
  return lines;
}

/**
 * Bills a customer for delivered orders, in one transaction: the next invoice number from
 * Settings is taken, the orders are marked invoiced, and the invoice is written. Two made at the
 * same moment get the next two numbers; one that fails takes none. VAT follows Settings; the due
 * date follows the contract the orders were priced by, or the customer's terms.
 */
export async function createInvoice(actor: CurrentUser, input: Record<string, unknown>, today = lagosToday()) {
  await connectDb();
  // Made on a phone with no signal (its id made there): sent again, the invoice it made.
  const phoneId = clientId(input);
  if (phoneId) {
    const earlier = await InvoiceModel.findOne({
      businessId: actor.businessId,
      $or: [{ _id: phoneId }, { phoneId: String(phoneId) }],
    }).lean();
    if (earlier) return (await views(actor.businessId, [earlier as unknown as Doc], today))[0];
  }
  const ids = Array.isArray(input.orderIds) ? [...new Set(input.orderIds.map(String))] : [];
  if (!ids.length || ids.some((id) => !Types.ObjectId.isValid(id)))
    throw new HttpError(400, "invalid_invoice", "Choose the delivered orders to invoice.", "orderIds");
  const issueDate = input.issueDate === undefined || input.issueDate === "" ? today : input.issueDate;
  if (typeof issueDate !== "string" || !isISODate(issueDate) || issueDate > today)
    throw new HttpError(400, "invalid_invoice", "Choose the invoice date: today or before.", "issueDate");
  const discountKobo = input.discountKobo ?? 0;
  if (typeof discountKobo !== "number" || !Number.isInteger(discountKobo) || discountKobo < 0)
    throw new HttpError(400, "invalid_invoice", "Enter the discount, or 0.", "discountKobo");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : "";

  const orders = await SalesOrderModel.find({ businessId: actor.businessId, _id: { $in: ids } }).lean();
  if (orders.length !== ids.length) throw new HttpError(404, "not_found", "One of those orders isn't here any more.");
  const customerId = String(orders[0].customerId);
  if (orders.some((o) => String(o.customerId) !== customerId))
    throw new HttpError(
      400,
      "invalid_invoice",
      "An invoice is for one customer: choose their orders only.",
      "orderIds",
    );
  const notReady = orders.find((o) => o.status !== "delivered");
  if (notReady)
    throw new HttpError(
      409,
      "not_delivered",
      notReady.status === "invoiced"
        ? `${notReady.number} is on an invoice already.`
        : `${notReady.number} isn't delivered yet: invoice it once the birds have gone.`,
      "orderIds",
    );
  // An order's own invoice (made with it, nothing paid, only it on it) gives way to this one.
  const own = await InvoiceModel.find({
    businessId: actor.businessId,
    _id: { $in: orders.map((o) => o.invoiceId).filter(Boolean) },
  }).lean();
  const replaced = own.filter((i) => i.state === "draft" && i.paidKobo === 0 && i.orderIds.length === 1);
  const taken = orders.find((o) => o.invoiceId && !replaced.some((i) => String(i._id) === String(o.invoiceId)));
  if (taken) throw new HttpError(409, "not_delivered", `${taken.number} is on an invoice already.`, "orderIds");
  const customer = await CustomerModel.findOne(
    { _id: customerId, businessId: actor.businessId },
    { termsDays: 1 },
  ).lean();
  const contractId = orders.find((o) => o.contractId)?.contractId;
  const contract = contractId ? await ContractModel.findById(contractId, { termsDays: 1 }).lean() : null;
  const terms = contract?.termsDays ?? customer?.termsDays ?? (await readSettings(actor.businessId)).paymentTermsDays;
  const settings = await readSettings(actor.businessId);
  const lines = await linesFor(actor.businessId, orders as never);
  const totals = invoiceTotals(lines, discountKobo, settings.vatEnabled ? settings.vatRateBps : null);
  if (discountKobo > totals.subtotalKobo)
    throw new HttpError(400, "invalid_invoice", "The discount is more than the invoice.", "discountKobo");

  // The orders' own drafts give way: the first keeps its number (so none is skipped) and becomes
  // this invoice; the others go.
  const [keep, ...gone] = [...replaced].sort((x, y) => x.number.localeCompare(y.number));
  const fields = {
    ...(phoneId && { phoneId: String(phoneId) }),
    customerId,
    orderIds: ids,
    lines,
    issueDate,
    dueDate: addDays(issueDate, terms),
    ...totals,
    vatRateBps: settings.vatEnabled ? settings.vatRateBps : null,
    notes,
  };
  const doc = await withTransaction(async (session) => {
    let invoice;
    if (keep) {
      invoice = (await InvoiceModel.findOneAndUpdate({ _id: keep._id }, { $set: fields }, { session, new: true }))!;
    } else {
      const number = await nextInvoiceNumber(actor.businessId, { now: new Date(`${issueDate}T12:00:00Z`), session });
      [invoice] = await InvoiceModel.create(
        [{ ...(phoneId && { _id: phoneId }), businessId: actor.businessId, createdBy: actor.id, number, ...fields }],
        {
          session,
        },
      );
    }
    if (gone.length)
      await InvoiceModel.updateMany(
        { _id: { $in: gone.map((i) => i._id) } },
        { $set: { deletedAt: new Date() } },
        { session },
      );
    // Guarded, so two invoices can't take the same order at once.
    const moved = await SalesOrderModel.updateMany(
      {
        businessId: actor.businessId,
        _id: { $in: ids },
        status: "delivered",
        invoiceId: { $in: [null, ...replaced.map((i) => i._id)] },
      },
      { $set: { status: "invoiced", invoiceId: invoice._id } },
      { session },
    );
    if (moved.modifiedCount !== ids.length)
      throw new HttpError(409, "not_delivered", "Someone invoiced one of those orders just now.", "orderIds");
    return invoice;
  }).catch((error) => {
    // The phone's id is another record's: refused, never shared.
    if (isIdClash(error)) throw idTaken();
    throw error;
  });
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}
