import "server-only";

import { Types } from "mongoose";

import { type ContractInput, contractStatus } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import { ContractModel } from "@/models/contract";
import { ContractChangeModel } from "@/models/contract-change";

import { changeView, diff, pendingFor, tellOwners } from "./changes";
import { assertNoOverlap, clean } from "./making";
import { type Doc, customerNames, view } from "./views";

export async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await ContractModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That contract isn't here any more.");
  return doc;
}

const stale = () => new HttpError(409, "stale", "Someone changed this contract while you were editing. Open it again.");

/** Changes a draft or a running contract (an ended one stays as it was), from a form no older than the last save. */
export async function updateContract(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
  origin = "",
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  const status = contractStatus(doc as unknown as Doc, today);
  if (status === "terminated" || status === "expired")
    throw new HttpError(409, "ended", `${doc.number} has ended, so it stays as agreed. Write a new contract instead.`);
  const values = clean({ ...input, customerId: String(doc.customerId) });
  // An agreed contract changes only with an owner's say: anyone else's change waits for one.
  if (doc.status === "active") {
    const { before, after } = diff(doc.toObject() as unknown as ContractInput, values);
    if (!Object.keys(after).length)
      return view(
        doc.toObject() as unknown as Doc,
        await customerNames(actor.businessId),
        today,
        await pendingFor(actor.businessId, doc._id),
      );
    await assertNoOverlap(actor.businessId, values, doc._id);
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
    if (!can(actor.role, "contract.approve")) {
      if (await ContractChangeModel.exists({ businessId: actor.businessId, contractId: doc._id, status: "pending" }))
        throw new HttpError(
          409,
          "change_waiting",
          `A change to ${doc.number} is already waiting for an owner. Wait for their answer, or ask them.`,
        );
      const change = await ContractChangeModel.create({
        businessId: actor.businessId,
        createdBy: actor.id,
        contractId: doc._id,
        before,
        after,
        reason,
      });
      await tellOwners(actor, doc.number, `${origin}/contracts/${String(doc._id)}`).catch((error) =>
        console.error("[contracts] change email", error),
      );
      return view(
        doc.toObject() as unknown as Doc,
        await customerNames(actor.businessId),
        today,
        await changeView(change.toObject()),
      );
    }
    // An owner's change is approved as it's made, and kept on the record like any other.
    await ContractChangeModel.create({
      businessId: actor.businessId,
      createdBy: actor.id,
      contractId: doc._id,
      before,
      after,
      reason,
      status: "approved",
      decidedBy: actor.id,
      decidedAt: new Date(),
    });
  }
  // A new end date may be close again: warn about it then.
  if (values.endDate !== doc.endDate) doc.endingWarnedAt = null;
  doc.set(values);
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}
