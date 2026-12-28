import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { approvalNeeded, expenseDecided } from "@/lib/emails/templates";
import { UserModel } from "@/models/user";
import { AssetModel } from "@/models/asset";
import { ExpenseModel } from "@/models/expense";
import { StockMovementModel } from "@/models/stock-movement";

import { load } from "./changing";
import { type Doc, type ExpenseView, view } from "./views";

/** Tells the owners an expense is waiting for their approval. */
export async function askOwners(actor: CurrentUser, expense: ExpenseView) {
  const owners = await UserModel.find(
    { businessId: actor.businessId, role: "owner", status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const owner of owners)
    await sendTemplate(
      actor.businessId,
      owner.email,
      approvalNeeded({
        owner: owner.name,
        actor: actor.name,
        number: expense.number,
        description: expense.description,
        amountKobo: expense.amountKobo,
        link: `${appOrigin()}/expenses?open=${expense.id}`,
      }),
    );
}

/** The longest a decision made on a phone with no signal is taken as made then, not when it arrived. */
const DECIDED_WITHIN_MS = 30 * 86_400_000;

/**
 * When the owner decided: the moment on their phone when it was made there with no signal (and sent
 * later), else now. Never in the future, nor older than 30 days.
 */
export function decidedAt(at: unknown, now = new Date()) {
  const t = typeof at === "string" ? Date.parse(at) : Number.NaN;
  if (!Number.isFinite(t) || t > now.getTime() + 60_000 || t < now.getTime() - DECIDED_WITHIN_MS) return now;
  return new Date(Math.min(t, now.getTime()));
}

/** An owner approves an expense waiting for approval: it counts from now. */
export async function approveExpense(actor: CurrentUser, id: string, at?: unknown) {
  const doc = await load(actor, id);
  if (doc.approval !== "pending") throw new HttpError(409, "not_pending", `${doc.number} isn't waiting for approval.`);
  doc.set({ approval: "approved", approvalNote: "", decidedBy: actor.id, decidedAt: decidedAt(at) });
  await doc.save();
  const v = view(doc.toObject() as unknown as Doc);
  await tellRecorder(actor, doc.createdBy, v, true, "");
  return v;
}

/**
 * An owner rejects an expense, with a reason: it doesn't count, isn't owed, can't be paid, and a
 * purchase's stock and equipment come off again. To fix one, record it again.
 */
export async function rejectExpense(actor: CurrentUser, id: string, reason: unknown, at?: unknown) {
  const doc = await load(actor, id);
  if (doc.approval !== "pending") throw new HttpError(409, "not_pending", `${doc.number} isn't waiting for approval.`);
  const note = typeof reason === "string" ? reason.trim() : "";
  if (!note || note.length > 300)
    throw new HttpError(400, "invalid_reason", "Say why, so they can put it right (up to 300 characters).", "reason");
  await withTransaction(async (session) => {
    doc.$session(session);
    doc.set({ approval: "rejected", approvalNote: note, decidedBy: actor.id, decidedAt: decidedAt(at) });
    await doc.save();
    const movements = await StockMovementModel.find({ "source.kind": "purchase", "source.id": doc._id }).session(
      session,
    );
    for (const m of movements) await m.softDelete();
    const assets = await AssetModel.find({ expenseId: doc._id }).session(session);
    for (const a of assets) await a.softDelete();
  });
  const v = view(doc.toObject() as unknown as Doc);
  await tellRecorder(actor, doc.createdBy, v, false, note);
  return v;
}

/** Whoever recorded an expense hears what the owner decided (not the owner deciding their own). */
async function tellRecorder(
  actor: CurrentUser,
  recorder: unknown,
  expense: ExpenseView,
  approved: boolean,
  note: string,
) {
  if (!recorder || String(recorder) === actor.id) return;
  const who = await UserModel.findOne({ _id: recorder, status: "active" }, { email: 1, name: 1 }).lean();
  if (!who) return;
  await sendTemplate(
    actor.businessId,
    who.email,
    expenseDecided({
      name: who.name,
      owner: actor.name,
      number: expense.number,
      description: expense.description,
      amountKobo: expense.amountKobo,
      approved,
      note,
      link: `${appOrigin()}/expenses?open=${expense.id}`,
    }),
  ).catch((error) => console.error("[expenses] decision email", error));
}

/** How many expenses are waiting for an owner. */
export async function pendingApprovals(businessId: string) {
  await connectDb();
  return ExpenseModel.countDocuments({ businessId, approval: "pending" });
}
