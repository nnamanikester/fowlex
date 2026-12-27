import "server-only";

import { Types } from "mongoose";

import {
  type BankAccount,
  nameKey,
  normalisePhone,
  SUPPLIES,
  SUPPLY_LABELS,
  type SupplierInput,
  tidyName,
  validateSupplier,
} from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { mongoSort, type PageAsk, type Paged, pagedOf, type SortAsk } from "@/lib/paging";
import { SUPPLIER_SORT_FIELDS, type SupplierSort } from "./sorts";
import { pinnedPage } from "@/lib/pinned-page";
import { checkedBank, type SavedAccount } from "@/lib/paystack/accounts";
import { createRecipient } from "@/lib/paystack/banks";
import { SupplierModel } from "@/models/supplier";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";

export type SupplierView = Omit<SupplierInput, "bank"> & {
  id: string;
  version: number;
  archived: boolean;
  bank: (BankAccount & { payable: boolean }) | null;
};

type Doc = Omit<SupplierInput, "bank"> & {
  _id: unknown;
  __v?: number;
  archived?: boolean;
  bank?: (BankAccount & { recipientCode?: string | null }) | null;
};
const view = (s: Doc): SupplierView => ({
  id: String(s._id),
  version: s.__v ?? 0,
  name: s.name,
  supplies: s.supplies ?? [],
  contactName: s.contactName ?? "",
  phone: s.phone ?? "",
  email: s.email ?? "",
  address: s.address ?? "",
  notes: s.notes ?? "",
  archived: s.archived ?? false,
  bank: s.bank
    ? {
        bankCode: s.bank.bankCode,
        bankName: s.bank.bankName,
        accountNumber: s.bank.accountNumber,
        accountName: s.bank.accountName,
        payable: !!s.bank.recipientCode,
      }
    : null,
});

/** The farm's suppliers, A to Z. */
export async function listSuppliers(businessId: string): Promise<SupplierView[]> {
  await connectDb();
  const docs = await SupplierModel.find({ businessId }).collation({ locale: "en" }).sort({ name: 1 }).lean();
  return docs.map((d) => view(d as unknown as Doc));
}

/** What the supplier list can be narrowed to: words, what they supply, active or archived (or all). */
export type SupplierFilters = { q?: string; supply?: string; status?: "active" | "archived" | "all" };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The suppliers a list's filters keep, as a MongoDB filter on the business's suppliers. */
export function supplierFilter(businessId: string, { q, supply, status = "active" }: SupplierFilters = {}) {
  const words = q?.trim();
  const supplies = words ? SUPPLIES.filter((s) => SUPPLY_LABELS[s].toLowerCase().includes(words.toLowerCase())) : [];
  return {
    businessId,
    ...(supply && { supplies: supply }),
    ...(status === "archived" ? { archived: true } : status === "active" ? { archived: { $ne: true } } : {}),
    ...(words && {
      $or: [
        { name: { $regex: escape(words), $options: "i" } },
        { contactName: { $regex: escape(words), $options: "i" } },
        ...(supplies.length ? [{ supplies: { $in: supplies } }] : []),
      ],
    }),
  };
}

/**
 * A page of the farm's suppliers, A to Z, read from the database with the total the filters match.
 * `first` puts those suppliers at the top in that order (the list's "owed most" order); `extra`
 * narrows it further (owed money, bought from, no bank).
 */
export async function pageSuppliers(
  businessId: string,
  filters: SupplierFilters,
  ask: PageAsk,
  { first = [], extra, sort }: { first?: string[]; extra?: Record<string, unknown>; sort?: SortAsk<SupplierSort> } = {},
): Promise<Paged<SupplierView>> {
  await connectDb();
  const filter = supplierFilter(businessId, filters);
  const { docs, total } = await pinnedPage(
    SupplierModel as never,
    extra ? { ...filter, $and: [extra] } : filter,
    // An order asked for is the whole list's: nothing goes first then.
    sort ? [] : first,
    { sort: mongoSort(sort, SUPPLIER_SORT_FIELDS, { name: 1, _id: 1 }), collation: { locale: "en" }, ask },
  );
  return pagedOf(
    docs.map((d) => view(d as unknown as Doc)),
    total,
    ask,
  );
}

/** How many suppliers the business has on file, archived ones too. */
export async function countSuppliers(businessId: string) {
  await connectDb();
  return SupplierModel.countDocuments({ businessId });
}

export async function getSupplier(businessId: string, id: string): Promise<SupplierView | null> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await SupplierModel.findOne({ _id: id, businessId }).lean();
  return doc ? view(doc as unknown as Doc) : null;
}

function clean(input: Record<string, unknown>) {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : (v ?? ""));
  const values = {
    name: typeof input.name === "string" ? tidyName(input.name) : input.name,
    supplies: input.supplies ?? [],
    contactName: text(input.contactName),
    phone: text(input.phone),
    email: typeof input.email === "string" ? input.email.trim().toLowerCase() : (input.email ?? ""),
    address: text(input.address),
    notes: text(input.notes),
    bank: input.bank ?? null,
  };
  const errors = validateSupplier(values);
  const [field] = Object.keys(errors) as (keyof SupplierInput)[];
  if (field) throw new HttpError(400, "invalid_supplier", errors[field]!, field);
  const v = values as SupplierInput;
  return { ...v, phone: v.phone ? normalisePhone(v.phone)! : "", supplies: [...new Set(v.supplies)] };
}

const duplicate = (name: string) =>
  new HttpError(409, "duplicate_name", `There's already a supplier called ${name}.`, "name");
const stale = () => new HttpError(409, "stale", "Someone changed this supplier while you were editing. Open it again.");

/** Adds a supplier; `id`, made on the phone with no signal, becomes its `_id` (sent again: the same one). */
export async function createSupplier(actor: CurrentUser, input: Record<string, unknown>): Promise<SupplierView> {
  await connectDb();
  const _id = clientId(input);
  const earlier = _id ? await SupplierModel.findOne({ _id, businessId: actor.businessId }).lean() : null;
  if (earlier) return view(earlier as unknown as Doc);
  const values = clean(input);
  if (await SupplierModel.exists({ businessId: actor.businessId, nameKey: nameKey(values.name) }))
    throw duplicate(values.name);
  const bank = await checkedBank(values.bank);
  try {
    const doc = await SupplierModel.create({
      ...(_id && { _id }),
      ...values,
      bank,
      nameKey: nameKey(values.name),
      businessId: actor.businessId,
      createdBy: actor.id,
    });
    return view(doc.toObject() as unknown as Doc);
  } catch (error) {
    if (isIdClash(error)) throw idTaken();
    if ((error as { code?: number }).code === 11000) throw duplicate(values.name);
    throw error;
  }
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await SupplierModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That supplier doesn't exist any more.");
  return doc;
}

/** Saves a supplier from a form no older than the last save; `archived` hides it from new purchases. */
export async function updateSupplier(actor: CurrentUser, id: string, input: Record<string, unknown>, version: unknown) {
  const values = clean(input);
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  const before = doc.toObject() as unknown as Doc;
  const bank = await checkedBank(values.bank, before.bank as SavedAccount | null | undefined);
  doc.set({
    ...values,
    bank,
    nameKey: nameKey(values.name),
    ...(typeof input.archived === "boolean" && { archived: input.archived }),
  });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw duplicate(values.name);
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc);
}

/** Removes a supplier (kept, hidden and audited). */
export async function deleteSupplier(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  await doc.softDelete();
}

/**
 * The Paystack recipient to pay a supplier, made now if Paystack couldn't make it when the account
 * was saved. Refused when the supplier has no bank account.
 */
export async function payableRecipient(businessId: string, id: string) {
  const doc = await SupplierModel.findOne({ _id: id, businessId });
  if (!doc) throw new HttpError(404, "not_found", "That supplier doesn't exist any more.");
  const bank = doc.bank;
  if (!bank)
    throw new HttpError(
      409,
      "no_bank",
      `Add ${doc.name}'s bank account before paying them through Paystack.`,
      "supplierId",
    );
  if (!bank.recipientCode) {
    bank.recipientCode = await createRecipient(bank);
    await doc.save();
  }
  return {
    recipientCode: bank.recipientCode,
    name: doc.name,
    bank: { ...view(doc.toObject() as unknown as Doc).bank! },
  };
}
