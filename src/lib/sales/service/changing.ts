import "server-only";

import { Types } from "mongoose";

import { orderTotal, orderChicks, orderTrays } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { syncOrderChicks, syncOrderEggs } from "@/lib/inventory/movements";
import { connectDb } from "@/lib/db";
import { assertOrderUnpaid, syncOrderInvoice } from "@/lib/invoices/service";
import { SalesOrderModel } from "@/models/sales-order";

import { assertBirds, assertChicks, assertEggs } from "./delivering";
import { checkCredit, prepare } from "./making";
import { outstanding } from "./prices";
import { type Doc, views } from "./views";

/** The order as it is now (its invoice may have just been made). */
export async function fresh(businessId: string, id: unknown) {
  const doc = (await SalesOrderModel.findById(id).lean())!;
  return (await views(businessId, [doc as unknown as Doc]))[0];
}

export async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await SalesOrderModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That order isn't here any more.");
  return doc;
}

export const stale = () =>
  new HttpError(409, "stale", "Someone changed this order while you were working on it. Open it again.");

export async function saveDoc(doc: InstanceType<typeof SalesOrderModel>) {
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
}

/**
 * Changes an order, delivered or not, until money is paid on its invoice (the invoice follows):
 * the birds, their weight once weighed, the price, the day. A delivered order can't take more
 * birds than its batches have, counting its own.
 */
export async function updateOrder(actor: CurrentUser, id: string, input: Record<string, unknown>, version: unknown) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.status === "cancelled" || doc.status === "invoiced")
    throw new HttpError(
      409,
      "not_pending",
      doc.status === "cancelled"
        ? `${doc.number} was cancelled, so it stays as it was.`
        : `${doc.number} is on an invoice with other orders: change it there.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  const delivered = doc.status === "delivered";
  const { values, contractId, customer } = await prepare(actor, {
    ...input,
    customerId: String(doc.customerId),
    ...(delivered && { deliveryDate: doc.deliveredOn ?? doc.deliveryDate }),
  });
  if (delivered) {
    await assertBirds(actor.farmId, values.lines, doc.lines, values.deliveryDate);
    await assertEggs(actor.farmId, values, doc._id);
    await assertChicks(actor.farmId, values, doc._id);
  }
  const total = orderTotal(values);
  checkCredit(customer, await outstanding(actor.businessId, values.customerId, doc._id), total, input.confirm);
  doc.set({ ...values, contractId, totalKobo: total });
  await saveDoc(doc);
  if (delivered) {
    await syncOrderEggs(actor, { ...doc.toObject(), trays: orderTrays(values) });
    await syncOrderChicks(actor, { ...doc.toObject(), chicks: orderChicks(values) });
  }
  await syncOrderInvoice(actor.businessId, actor.id, doc._id);
  return fresh(actor.businessId, doc._id);
}
