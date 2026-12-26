import "server-only";

import { Types } from "mongoose";

import { checkCode, checkPin } from "../security";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";

import { giveBack } from "./outcome";
import { sendWithdrawal } from "./sending";
import { type Lean, withdrawalView } from "./views";

// ——— A second owner ———

async function loadForBusiness(user: CurrentUser, id: string) {
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id, businessId: user.businessId }).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  return w;
}

/**
 * Another owner approves a withdrawal waiting for them, with their own PIN and a two-step code: it
 * goes on to Fowlex's review if it needs one, else to the bank. Never the one who asked; never
 * after 24 hours (it expires, and the money is back).
 */
export async function approveWithdrawal(
  user: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  now = new Date(),
) {
  const w = await loadForBusiness(user, id);
  if (user.role !== "owner") throw new HttpError(403, "forbidden", "Only another owner can approve it.");
  if (String(w.requestedBy.id) === user.id)
    throw new HttpError(403, "own_withdrawal", "Another owner approves it: not the one who asked for it.");
  if (w.status !== "approval") throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  if (w.approval!.expiresAt <= now) {
    await giveBack(w, "expired", { failure: "No other owner approved it within 24 hours." });
    throw new HttpError(409, "expired", "It wasn't approved within 24 hours, so the money is back in the wallet.");
  }
  await checkPin(user, input.pin, now);
  await checkCode(user, "approve", input.code, { usedFor: `approve:${w.reference}`, now });
  const next: WithdrawalStatus = w.reviewReasons.length ? "review" : "pending";
  const moved = await WithdrawalModel.updateOne(
    { _id: w._id, status: "approval" },
    { $set: { status: next, "approval.by": { id: user.id, name: user.name }, "approval.at": now } },
  );
  if (!moved.modifiedCount) throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  if (next === "pending") await sendWithdrawal(w._id, now);
  return withdrawalView((await WithdrawalModel.findById(w._id).lean<Lean>())!);
}

/** An owner stops a withdrawal waiting for approval (the one who asked can call it off too). */
export async function declineWithdrawal(user: CurrentUser, id: string) {
  const w = await loadForBusiness(user, id);
  if (user.role !== "owner" && String(w.requestedBy.id) !== user.id)
    throw new HttpError(403, "forbidden", "Only an owner can stop it.");
  if (w.status !== "approval") throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  const mine = String(w.requestedBy.id) === user.id;
  await giveBack(w, mine ? "cancelled" : "rejected", {
    failure: mine ? `${user.name} called it off.` : `${user.name} didn't approve it.`,
    decision: { by: user.name, approved: false, reason: "" },
  });
  return withdrawalView((await WithdrawalModel.findById(w._id).lean<Lean>())!);
}
