import "server-only";

import { invoiceTotals } from "../rules";
import { HttpError } from "@/lib/auth/guard";
import { addDays } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { nextInvoiceNumber, readSettings } from "@/lib/settings/service";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

import { linesFor } from "./making";

/** An order's invoice that has money on it: the order stays as it is. */
export async function assertOrderUnpaid(businessId: string, order: { number: string; invoiceId?: unknown }) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne(
    { _id: order.invoiceId, businessId },
    { number: 1, paidKobo: 1, state: 1 },
  ).lean();
  if (invoice && invoice.state !== "void" && invoice.paidKobo > 0)
    throw new HttpError(
      409,
      "paid",
      `${invoice.number} has payments on it, so ${order.number} stays as it is. Record a refund to change it.`,
    );
}

/**
 * Paid in advance, an order can still be delivered: its invoice follows what was delivered (a
 * heavier weighing leaves a balance to pay). Refused only when that bill would come to less than
 * what's already been paid on it: the difference is refunded first.
 */
export async function assertDeliveryCoversPaid(
  businessId: string,
  order: { _id: unknown; number: string; invoiceId?: unknown },
  delivered: Record<string, unknown>,
) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne({ _id: order.invoiceId, businessId }).lean();
  if (!invoice || invoice.state === "void" || !(invoice.paidKobo > 0)) return;
  const orders = await SalesOrderModel.find({ businessId, _id: { $in: invoice.orderIds } }).lean();
  const after = orders.map((o) => (String(o._id) === String(order._id) ? { ...o, ...delivered } : o));
  const lines = await linesFor(businessId, after as never);
  const subtotal = lines.reduce((n, l) => n + l.amountKobo, 0);
  const { totalKobo } = invoiceTotals(lines, Math.min(invoice.discountKobo, subtotal), invoice.vatRateBps ?? null);
  if (totalKobo < invoice.paidKobo)
    throw new HttpError(
      409,
      "paid_more",
      `${order.number} comes to ${formatNaira(totalKobo)} delivered, but ${formatNaira(invoice.paidKobo)} was paid on ${invoice.number}. Record a refund of ${formatNaira(invoice.paidKobo - totalKobo)} first.`,
    );
}

/**
 * An order's invoice, made with the order and kept in step with it: every change to the order
 * (birds, weight, price, delivery, the day) rewrites its lines and totals, until money is paid on
 * it. Issued on the delivery day, due after the contract's or customer's terms. Not sent: that
 * stays a choice. An invoice billing several orders is rewritten from all of them. `delivered`:
 * an order paid in advance has just been delivered, so its paid invoice follows it too (never to
 * less than what's been paid, which `assertDeliveryCoversPaid` checked).
 */
export async function syncOrderInvoice(
  businessId: string,
  by: string | null,
  orderId: unknown,
  { delivered = false }: { delivered?: boolean } = {},
) {
  await connectDb();
  const order = await SalesOrderModel.findOne({ _id: orderId, businessId }).lean();
  if (!order || order.status === "cancelled") return null;
  const issueDate = order.deliveredOn ?? order.deliveryDate;
  const customer = await CustomerModel.findOne({ _id: order.customerId, businessId }, { termsDays: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const contract = order.contractId ? await ContractModel.findById(order.contractId, { termsDays: 1 }).lean() : null;
  const settings = await readSettings(businessId);
  const terms = contract?.termsDays ?? customer?.termsDays ?? settings.paymentTermsDays;
  const existing = order.invoiceId ? await InvoiceModel.findOne({ _id: order.invoiceId, businessId }) : null;
  if (existing && existing.state !== "void") {
    const paid = existing.paidKobo > 0;
    if (paid && !delivered) return existing;
    const orders = await SalesOrderModel.find({ businessId, _id: { $in: existing.orderIds } }).lean();
    const lines = await linesFor(businessId, orders as never);
    const totals = invoiceTotals(
      lines,
      Math.min(
        existing.discountKobo,
        lines.reduce((n, l) => n + l.amountKobo, 0),
      ),
      existing.vatRateBps ?? null,
    );
    if (paid && totals.totalKobo < existing.paidKobo) return existing;
    // Paid in advance, it keeps the days it was billed on; otherwise it's billed from delivery.
    existing.set(paid ? { lines, ...totals } : { lines, ...totals, issueDate, dueDate: addDays(issueDate, terms) });
    await existing.save();
    return existing;
  }
  const lines = await linesFor(businessId, [order] as never);
  const vat = settings.vatEnabled ? settings.vatRateBps : null;
  return withTransaction(async (session) => {
    const number = await nextInvoiceNumber(businessId, { now: new Date(`${issueDate}T12:00:00Z`), session });
    const [invoice] = await InvoiceModel.create(
      [
        {
          businessId,
          createdBy: by,
          number,
          customerId: order.customerId,
          orderIds: [order._id],
          lines,
          issueDate,
          dueDate: addDays(issueDate, terms),
          ...invoiceTotals(lines, 0, vat),
          vatRateBps: vat,
        },
      ],
      { session },
    );
    await SalesOrderModel.updateOne({ _id: order._id }, { $set: { invoiceId: invoice._id } }, { session });
    return invoice;
  });
}

/**
 * An order is deleted or called off: its invoice goes with it. One never sent is removed; one the
 * customer already has is voided (so its number still adds up), saying why. Transfer accounts
 * waiting on it stop.
 */
export async function dropOrderInvoice(
  businessId: string,
  order: { _id: unknown; number: string; invoiceId?: unknown },
  why: string,
) {
  if (!order.invoiceId) return;
  const invoice = await InvoiceModel.findOne({ _id: order.invoiceId, businessId });
  if (!invoice || invoice.state === "void") return;
  const others = invoice.orderIds.filter((id) => String(id) !== String(order._id));
  if (others.length) {
    // Billed with other orders: they stay on it, this one comes off.
    invoice.set({ orderIds: others });
    await invoice.save();
    await syncOrderInvoice(businessId, null, others[0]);
    return;
  }
  if (invoice.state === "draft") await invoice.softDelete();
  else {
    invoice.set({ state: "void", voidedAt: new Date(), voidReason: why.slice(0, 300) });
    await invoice.save();
  }
  const { CollectionModel } = await import("@/models/collection");
  await CollectionModel.updateMany(
    { businessId, invoiceId: invoice._id, status: "waiting" },
    { $set: { status: "expired" } },
  );
}
