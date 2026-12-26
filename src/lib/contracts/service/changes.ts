import "server-only";

import { Types } from "mongoose";

import { type ContractInput, contractStatus } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { contractChangeAsked, contractChangeDecided } from "@/lib/emails/templates";
import { ContractChangeModel } from "@/models/contract-change";
import { UserModel } from "@/models/user";

import { load } from "./changing";
import { assertNoOverlap, clean } from "./making";
import { CHANGEABLE, type ChangeTerms, type ChangeView, type Doc, customerNames, view } from "./views";

export type ChangeDoc = {
  _id: unknown;
  contractId: unknown;
  status: ChangeView["status"];
  before: ChangeTerms;
  after: ChangeTerms;
  reason?: string;
  createdBy?: unknown;
  createdAt?: Date;
  decidedBy?: unknown;
  decidedAt?: Date | null;
  decisionNote?: string;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only the terms that differ, as they were and as they would be. */
export function diff(current: Partial<ContractInput>, next: ContractInput) {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of CHANGEABLE) {
    const was =
      k === "document" && current.document
        ? { url: current.document.url, name: current.document.name ?? "" }
        : current[k];
    if (!same(was, next[k])) {
      before[k] = was ?? null;
      after[k] = next[k];
    }
  }
  return { before: before as ChangeTerms, after: after as ChangeTerms };
}

export async function namesOf(ids: unknown[]) {
  const users = await UserModel.find({ _id: { $in: ids.filter(Boolean) } }, { name: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

export async function changeView(c: ChangeDoc, who?: Map<string, string>): Promise<ChangeView> {
  const people = who ?? (await namesOf([c.createdBy, c.decidedBy]));
  return {
    id: String(c._id),
    contractId: String(c.contractId),
    status: c.status,
    before: c.before,
    after: c.after,
    reason: c.reason ?? "",
    requestedBy: people.get(String(c.createdBy)) ?? "Someone",
    requestedAt: (c.createdAt ?? new Date()).toISOString(),
    decidedBy: c.decidedBy ? (people.get(String(c.decidedBy)) ?? "An owner") : null,
    decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
    decisionNote: c.decisionNote ?? "",
  };
}

export async function pendingFor(businessId: string, contractId: unknown) {
  const c = await ContractChangeModel.findOne({
    businessId,
    contractId: contractId as Types.ObjectId,
    status: "pending",
  }).lean();
  return c ? changeView(c as unknown as ChangeDoc) : null;
}

/** Every change to a contract, newest first: waiting, approved and turned down. */
export async function listChanges(businessId: string, contractId: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(contractId)) return [];
  const docs = (await ContractChangeModel.find({ businessId, contractId })
    .sort({ _id: -1 })
    .lean()) as unknown as ChangeDoc[];
  const who = await namesOf(docs.flatMap((d) => [d.createdBy, d.decidedBy]));
  return Promise.all(docs.map((d) => changeView(d, who)));
}

export async function tellOwners(actor: CurrentUser, number: string, link: string) {
  const owners = await UserModel.find(
    { businessId: actor.businessId, role: "owner", status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const o of owners)
    await sendTemplate(
      actor.businessId,
      o.email,
      contractChangeAsked({ owner: o.name, actor: actor.name, number, link }),
      {
        origin: new URL(link).origin,
      },
    );
}

/**
 * An owner approves a change (the contract takes the new terms, checked as any edit is) or turns
 * it down with a reason. Either way it stays on the contract's record, and whoever asked is told.
 */
export async function decideChange(
  actor: CurrentUser,
  changeId: string,
  input: { approve?: unknown; note?: unknown },
  today = lagosToday(),
) {
  await connectDb();
  const change = Types.ObjectId.isValid(changeId)
    ? await ContractChangeModel.findOne({ _id: changeId, businessId: actor.businessId })
    : null;
  if (!change) throw new HttpError(404, "not_found", "That change isn't here any more.");
  if (change.status !== "pending") throw new HttpError(409, "decided", `That change was ${change.status} already.`);
  const doc = await load(actor, String(change.contractId));
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  if (input.approve === true) {
    const status = contractStatus(doc as unknown as Doc, today);
    if (status !== "active" && status !== "draft")
      throw new HttpError(409, "ended", `${doc.number} has ended, so it stays as agreed.`);
    const values = clean({
      ...(doc.toObject() as object),
      ...(change.after as object),
      customerId: String(doc.customerId),
    });
    if (doc.status === "active") await assertNoOverlap(actor.businessId, values, doc._id);
    if (values.endDate !== doc.endDate) doc.endingWarnedAt = null;
    doc.set(values);
    await doc.save();
  } else if (!note) throw new HttpError(400, "invalid_change", "Say why, so they know what to change.", "note");
  change.set({
    status: input.approve === true ? "approved" : "rejected",
    decidedBy: actor.id,
    decidedAt: new Date(),
    decisionNote: note,
  });
  await change.save();
  const asker = await UserModel.findById(change.createdBy, { email: 1, name: 1 }).lean();
  if (asker)
    await sendTemplate(
      actor.businessId,
      asker.email,
      contractChangeDecided({
        name: asker.name,
        owner: actor.name,
        number: doc.number,
        approved: input.approve === true,
        note,
        link: `${appOrigin()}/contracts/${String(doc._id)}`,
      }),
    ).catch((error) => console.error("[contracts] decision email", error));
  return view(doc.toObject() as unknown as Doc, await customerNames(actor.businessId), today);
}
