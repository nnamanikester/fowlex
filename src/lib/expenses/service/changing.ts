import "server-only";

import { Types } from "mongoose";

import { assertCategory } from "../categories-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ExpenseModel } from "@/models/expense";

import { clean, resolve } from "./making";
import { businessFarm, pick } from "./paying";
import { type Doc, view } from "./views";

export async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await ExpenseModel.findOne({ _id: id, businessId: actor.businessId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That expense doesn't exist any more.");
  return doc;
}

/**
 * Changes what doesn't move money or stock: notes, the receipt, the batch it's charged to and the
 * payee's name. Anything else is deleted and recorded again.
 */
export async function updateExpense(actor: CurrentUser, id: string, input: Record<string, unknown>, version: unknown) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", "Someone changed this expense while you were editing. Open it again.");
  if (doc.source?.kind === "payout-fee")
    throw new HttpError(409, "automatic", "Fowlex keeps this one in step with its transfer.");
  const current = view(doc.toObject() as unknown as Doc);
  const values = clean(
    { ...current, ...pick(input, ["notes", "receipt", "batchId", "hatchery", "payeeName"]), date: current.date },
    "9999-12-31",
    { keepBulk: true },
  );
  const moved =
    values.batchId !== current.batchId
      ? (await resolve(actor, { ...values, lines: [], supplierId: null })).batch
      : null;
  // What the business paid Fowlex: its category and the farm it's charged to (or shared) change too.
  if (doc.source?.kind === "subscription") {
    if ("category" in input && input.category !== doc.category)
      doc.set({ category: (await assertCategory(actor.businessId, input.category)).key });
    if ("farmId" in input) doc.set({ farmId: await businessFarm(actor.businessId, input.farmId) });
  }
  doc.set({
    ...(moved && { farmId: moved.farmId }),
    notes: values.notes,
    receipt: values.receipt,
    batchId: values.batchId,
    hatchery: values.hatchery,
    payeeName: values.payeeName,
  });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", "Someone changed this expense while you were editing. Open it again.");
    throw error;
  }
  return view(doc.toObject() as unknown as Doc);
}
