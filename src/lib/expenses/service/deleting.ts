import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { withTransaction } from "@/lib/db";
import { AssetModel } from "@/models/asset";
import { PayoutModel } from "@/models/payout";
import { StockMovementModel } from "@/models/stock-movement";

import { load } from "./changing";

/**
 * Removes an expense and the stock it brought in (kept, hidden and audited). Not one paid, or
 * being paid, through Paystack: that money has moved.
 */
export async function deleteExpense(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.source?.kind === "payout-fee")
    throw new HttpError(409, "automatic", "Fowlex keeps this one in step with its transfer.");
  if (doc.source?.kind === "batch")
    throw new HttpError(409, "from_batch", "These are a batch's chicks: change or delete the batch instead.");
  if (doc.source?.kind === "health")
    throw new HttpError(409, "from_health", "This came from a health record: change or delete it there.");
  if (doc.source?.kind === "advance")
    throw new HttpError(409, "from_advance", "This is a salary advance: remove it on the person's page in People.");
  if (doc.source?.kind === "payslip")
    throw new HttpError(409, "from_payroll", "This is someone's pay: it comes and goes with its payroll run.");
  if (doc.source?.kind === "subscription")
    throw new HttpError(409, "from_subscription", "This is what you paid Fowlex, so it stays on record.");
  if (await PayoutModel.exists({ expenseId: doc._id, status: { $in: ["pending", "otp", "success"] } }))
    throw new HttpError(409, "has_payout", "Money for this went through Paystack, so it stays on record.");
  await withTransaction(async (session) => {
    doc.$session(session);
    await doc.softDelete();
    const movements = await StockMovementModel.find({ "source.kind": "purchase", "source.id": doc._id }).session(
      session,
    );
    for (const m of movements) await m.softDelete();
    const assets = await AssetModel.find({ expenseId: doc._id }).session(session);
    for (const a of assets) await a.softDelete();
  });
}
