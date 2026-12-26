import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db";
import { SalesOrderModel } from "@/models/sales-order";

import { load } from "./changing";
import { type Doc, views } from "./views";

/**
 * Voids an invoice made in error: it keeps its number (so none is ever missing) and says why, and
 * its orders can be invoiced again. One with payments on it can't be voided.
 */
export async function voidInvoice(actor: CurrentUser, id: string, reason: unknown, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.state === "void") throw new HttpError(409, "void", `${doc.number} is void already.`);
  if (doc.paidKobo > 0)
    throw new HttpError(409, "has_payments", `${doc.number} has payments on it, so it stays. Record a refund instead.`);
  const why = typeof reason === "string" ? reason.trim() : "";
  if (!why) throw new HttpError(400, "invalid_invoice", "Say why it's void, for the record.", "voidReason");
  await withTransaction(async (session) => {
    doc.$session(session);
    doc.set({ state: "void", voidedAt: new Date(), voidReason: why.slice(0, 300) });
    await doc.save();
    // Off the invoice: an order billed after delivery is delivered again; one still to deliver stays so.
    await SalesOrderModel.updateMany(
      { businessId: actor.businessId, invoiceId: doc._id },
      [
        {
          $set: {
            invoiceId: null,
            status: { $cond: [{ $eq: ["$status", "invoiced"] }, "delivered", "$status"] },
          },
        },
      ],
      { session, updatePipeline: true },
    );
  });
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}
