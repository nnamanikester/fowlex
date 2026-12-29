import "server-only";

import { Types } from "mongoose";

import { invoiceTotals } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { InvoiceModel } from "@/models/invoice";

import { type Doc, views } from "./views";

/** An invoice by its id, or by the id a phone made for it (saved after it on that phone). */
export const byId = (id: string) => ({ $or: [{ _id: id }, { phoneId: id }] });

export async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await InvoiceModel.findOne({ ...byId(id), businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  return doc;
}

const stale = () =>
  new HttpError(409, "stale", "Someone changed this invoice while you were working on it. Open it again.");

/** Changes a draft's discount, due date or notes, from a form no older than the last save. */
export async function updateInvoice(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  if (doc.state !== "draft")
    throw new HttpError(409, "not_draft", `${doc.number} has been sent, so it stays as the customer has it.`);
  const discountKobo = input.discountKobo ?? doc.discountKobo;
  if (
    typeof discountKobo !== "number" ||
    !Number.isInteger(discountKobo) ||
    discountKobo < 0 ||
    discountKobo > doc.subtotalKobo
  )
    throw new HttpError(400, "invalid_invoice", "Enter a discount from 0 to the invoice's amount.", "discountKobo");
  const dueDate = input.dueDate ?? doc.dueDate;
  if (typeof dueDate !== "string" || !isISODate(dueDate) || dueDate < doc.issueDate)
    throw new HttpError(400, "invalid_invoice", "Choose a due date on or after the invoice date.", "dueDate");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : doc.notes;
  doc.set({ ...invoiceTotals(doc.lines, discountKobo, doc.vatRateBps ?? null), dueDate, notes });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}
