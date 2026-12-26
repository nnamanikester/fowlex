import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { syncOrderChicks, syncOrderEggs } from "@/lib/inventory/movements";
import { assertOrderUnpaid, dropOrderInvoice } from "@/lib/invoices/service";

import { load } from "./changing";
import { type Doc, views } from "./views";

/** Calls off an order still to deliver; it stays on record as cancelled. */
export async function cancelOrder(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.status !== "pending")
    throw new HttpError(
      409,
      "not_pending",
      `${doc.number} was ${doc.status === "cancelled" ? "cancelled already" : "delivered"}.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  doc.status = "cancelled";
  await doc.save();
  await syncOrderEggs(actor, { ...doc.toObject(), trays: 0 });
  await syncOrderChicks(actor, { ...doc.toObject(), chicks: 0 });
  await dropOrderInvoice(actor.businessId, doc, `${doc.number} was cancelled`);
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc]))[0];
}

/**
 * Deletes an order made by mistake, delivered or not, until money is paid on its invoice. Its
 * invoice goes with it (removed, or voided if the customer was sent it), and whatever it changed
 * comes back: delivered birds count as live again, the customer owes nothing for it, a contract's
 * record no longer counts it. Kept hidden in the audit trail.
 */
export async function deleteOrder(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.status === "invoiced")
    throw new HttpError(
      409,
      "on_invoice",
      `${doc.number} is on an invoice with other orders: take it off there first.`,
    );
  await assertOrderUnpaid(actor.businessId, doc);
  await dropOrderInvoice(actor.businessId, doc, `${doc.number} was deleted`);
  await doc.softDelete();
  // Delivered eggs and chicks come back into stock.
  await syncOrderEggs(actor, { ...doc.toObject(), status: "cancelled", trays: 0 });
  await syncOrderChicks(actor, { ...doc.toObject(), status: "cancelled", chicks: 0 });
}
