import "server-only";

import { Types } from "mongoose";

import { type EmployeeInput, tidyName, validateEmployee } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { checkedBank, type SavedAccount } from "@/lib/paystack/accounts";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { createRecipient } from "@/lib/paystack/banks";
import { normalisePhone } from "@/lib/suppliers/rules";
import { BatchModel } from "@/models/batch";
import { EmployeeModel } from "@/models/employee";
import { UserModel } from "@/models/user";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";

export type EmployeeView = Omit<EmployeeInput, "bank"> & {
  id: string;
  version: number;
  status: "active" | "left";
  leftOn: string | null;
  bank: { bankCode: string; bankName: string; accountNumber: string; accountName: string; payable: boolean } | null;
  /** They can sign in to Fowlex (a user with their email on the farm). */
  hasLogin: boolean;
};

type Doc = Omit<EmployeeInput, "bank" | "batchIds"> & {
  _id: unknown;
  __v?: number;
  batchIds?: unknown[];
  status: "active" | "left";
  leftOn?: string | null;
  bank?: SavedAccount | null;
};
const view = (e: Doc, logins: Set<string>): EmployeeView => ({
  id: String(e._id),
  version: e.__v ?? 0,
  name: e.name,
  job: e.job ?? "",
  phone: e.phone ?? "",
  email: e.email ?? "",
  address: e.address ?? "",
  nextOfKinName: e.nextOfKinName ?? "",
  nextOfKinPhone: e.nextOfKinPhone ?? "",
  startDate: e.startDate,
  payType: e.payType,
  rateKobo: e.rateKobo,
  batchIds: (e.batchIds ?? []).map(String),
  notes: e.notes ?? "",
  status: e.status,
  leftOn: e.leftOn ?? null,
  bank: e.bank
    ? {
        bankCode: e.bank.bankCode,
        bankName: e.bank.bankName,
        accountNumber: e.bank.accountNumber,
        accountName: e.bank.accountName,
        payable: !!e.bank.recipientCode,
      }
    : null,
  hasLogin: !!e.email && logins.has(e.email),
});

const loginsOf = async (businessId: string) =>
  new Set((await UserModel.find({ businessId, status: "active" }, { email: 1 }).lean()).map((u) => u.email));

/** The farm's people: those working here first, A to Z. */
export async function listEmployees(businessId: string): Promise<EmployeeView[]> {
  await connectDb();
  const [docs, logins] = await Promise.all([
    EmployeeModel.find({ businessId }).collation({ locale: "en" }).sort({ status: 1, name: 1 }).lean(),
    loginsOf(businessId),
  ]);
  return docs.map((d) => view(d as unknown as Doc, logins));
}

/**
 * A page of the farm's people for the People board: those working here A to Z, and those who left
 * after them when `left` is asked for, with how many there are.
 */
export async function pageEmployees(
  businessId: string,
  ask: PageAsk,
  { left = false }: { left?: boolean } = {},
): Promise<Paged<EmployeeView>> {
  await connectDb();
  const filter = { businessId, ...(left ? {} : { status: "active" as const }) };
  const [docs, total, logins] = await Promise.all([
    EmployeeModel.find(filter)
      .collation({ locale: "en" })
      .sort({ status: 1, name: 1, _id: 1 })
      .skip(skipOf(ask))
      .limit(ask.size)
      .lean(),
    EmployeeModel.countDocuments(filter),
    loginsOf(businessId),
  ]);
  return pagedOf(
    docs.map((d) => view(d as unknown as Doc, logins)),
    total,
    ask,
  );
}

/** One person on the farm's list, or null. */
export async function getEmployee(businessId: string, id: string): Promise<EmployeeView | null> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const [doc, logins] = await Promise.all([
    EmployeeModel.findOne({ _id: id, businessId }).lean(),
    loginsOf(businessId),
  ]);
  return doc ? view(doc as unknown as Doc, logins) : null;
}

export type PeopleSummary = { working: number; left: number; monthlyKobo: number };

/** How many work here and have left, and the monthly salaries of those working: counted in the database. */
export async function peopleSummary(businessId: string): Promise<PeopleSummary> {
  await connectDb();
  const rows = await EmployeeModel.aggregate<{ _id: string; people: number; monthly: number }>([
    { $match: { businessId: new Types.ObjectId(businessId), deletedAt: null } },
    {
      $group: {
        _id: "$status",
        people: { $sum: 1 },
        monthly: { $sum: { $cond: [{ $eq: ["$payType", "monthly"] }, "$rateKobo", 0] } },
      },
    },
  ]);
  const of = (status: string) => rows.find((r) => r._id === status);
  return { working: of("active")?.people ?? 0, left: of("left")?.people ?? 0, monthlyKobo: of("active")?.monthly ?? 0 };
}

function clean(input: Record<string, unknown>, today: string) {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : (v ?? ""));
  const values = {
    name: typeof input.name === "string" ? tidyName(input.name) : input.name,
    job: text(input.job),
    phone: text(input.phone),
    email: typeof input.email === "string" ? input.email.trim().toLowerCase() : (input.email ?? ""),
    address: text(input.address),
    nextOfKinName: text(input.nextOfKinName),
    nextOfKinPhone: text(input.nextOfKinPhone),
    startDate: input.startDate === undefined || input.startDate === "" ? today : input.startDate,
    payType: input.payType,
    rateKobo: input.rateKobo,
    batchIds: input.batchIds ?? [],
    notes: text(input.notes),
    bank: input.bank ?? null,
  };
  const errors = validateEmployee(values, { today });
  const [field] = Object.keys(errors) as (keyof EmployeeInput)[];
  if (field) throw new HttpError(400, "invalid_employee", errors[field]!, field);
  const v = values as EmployeeInput;
  return {
    ...v,
    phone: v.phone ? normalisePhone(v.phone)! : "",
    nextOfKinPhone: v.nextOfKinPhone ? normalisePhone(v.nextOfKinPhone)! : "",
    // Only per-batch workers look after batches.
    batchIds: v.payType === "per-batch" ? [...new Set(v.batchIds)] : [],
  };
}

async function assertBatches(businessId: string, ids: string[]) {
  if (!ids.length) return;
  const found = await BatchModel.countDocuments({ businessId, _id: { $in: ids } });
  if (found !== ids.length) throw new HttpError(400, "invalid_employee", "Choose batches on the farm.", "batchIds");
}

/** Adds someone who works on the farm; their bank account is checked with the bank first. */
/** `id`, made on the phone for someone added with no signal, becomes theirs: sent again, the same person. */
export async function createEmployee(actor: CurrentUser, input: Record<string, unknown>, today = lagosToday()) {
  await connectDb();
  const _id = clientId(input);
  const earlier = _id ? await EmployeeModel.findOne({ _id, businessId: actor.businessId }).lean() : null;
  if (earlier) return view(earlier as unknown as Doc, await loginsOf(actor.businessId));
  const values = clean(input, today);
  await assertBatches(actor.businessId, values.batchIds);
  const bank = await checkedBank(values.bank);
  const doc = await EmployeeModel.create({
    ...(_id && { _id }),
    ...values,
    bank,
    businessId: actor.businessId,
    createdBy: actor.id,
  }).catch((error: unknown) => {
    throw isIdClash(error) ? idTaken() : error;
  });
  return view(doc.toObject() as unknown as Doc, await loginsOf(actor.businessId));
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await EmployeeModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That person isn't on the farm's list any more.");
  return doc;
}

const stale = () => new HttpError(409, "stale", "Someone changed this person while you were editing. Open it again.");

/** Saves someone's details from a form no older than the last save. */
export async function updateEmployee(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const values = clean(input, today);
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  await assertBatches(actor.businessId, values.batchIds);
  const bank = await checkedBank(values.bank, doc.bank as SavedAccount | null);
  doc.set({ ...values, bank });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc, await loginsOf(actor.businessId));
}

/** Someone leaves (kept for history, out of new payroll runs), or comes back. */
export async function setEmployeeStatus(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (input.status === "active") doc.set({ status: "active", leftOn: null });
  else if (input.status === "left") {
    const on = input.leftOn === undefined || input.leftOn === "" ? today : input.leftOn;
    if (typeof on !== "string" || !isISODate(on) || on > today || on < doc.startDate)
      throw new HttpError(400, "invalid_employee", "Choose their last day, from when they started to today.", "leftOn");
    doc.set({ status: "left", leftOn: on });
  } else throw new HttpError(400, "invalid_employee", "Choose working here or left.", "status");
  await doc.save();
  return view(doc.toObject() as unknown as Doc, await loginsOf(actor.businessId));
}

/** Removes someone added by mistake (kept, hidden and audited). Someone who was paid is marked as left instead. */
export async function deleteEmployee(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  await doc.softDelete();
}

/** The Paystack recipient to pay someone, made now if Paystack couldn't when the account was saved. */
export async function employeeRecipient(businessId: string, id: string) {
  const doc = await EmployeeModel.findOne({ _id: id, businessId });
  if (!doc) throw new HttpError(404, "not_found", "That person isn't on the farm's list any more.");
  if (!doc.bank) throw new HttpError(409, "no_bank", `Add ${doc.name}'s bank account to pay them through Paystack.`);
  if (!doc.bank.recipientCode) {
    doc.bank.recipientCode = await createRecipient(doc.bank);
    await doc.save();
  }
  const b = doc.bank;
  return {
    bankCode: b.bankCode,
    bankName: b.bankName,
    accountNumber: b.accountNumber,
    accountName: b.accountName,
    recipientCode: b.recipientCode,
  };
}
