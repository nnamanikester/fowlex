import "server-only";

import { type ContractInput, type ContractStatus, contractStatus, type StoredStatus } from "../rules";
import { CustomerModel } from "@/models/customer";

export type ContractView = ContractInput & {
  id: string;
  version: number;
  number: string;
  customerName: string;
  status: ContractStatus;
  terminatedOn: string | null;
  /** A change asked for and waiting for an owner, if there is one. */
  pendingChange: ChangeView | null;
};

/** The terms a change can touch, in the order a contract reads. */
export const CHANGEABLE = [
  "pricing",
  "priceKobo",
  "minBirds",
  "minPer",
  "deliveryEvery",
  "termsDays",
  "startDate",
  "endDate",
  "reviewOn",
  "notes",
  "document",
] as const;
export type Changeable = (typeof CHANGEABLE)[number];
export type ChangeTerms = Partial<Pick<ContractInput, Changeable>>;

export type ChangeView = {
  id: string;
  contractId: string;
  status: "pending" | "approved" | "rejected";
  before: ChangeTerms;
  after: ChangeTerms;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
};

/** As stored: every field has a default, so nothing is missing. */
export type Doc = Omit<ContractInput, "customerId"> & {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  status: StoredStatus;
  terminatedOn?: string | null;
};

export const view = (
  c: Doc,
  names: Map<string, string>,
  today: string,
  pending: ChangeView | null = null,
): ContractView => ({
  id: String(c._id),
  version: c.__v,
  number: c.number,
  customerId: String(c.customerId),
  customerName: names.get(String(c.customerId)) ?? "A removed customer",
  pricing: c.pricing,
  priceKobo: c.priceKobo,
  minBirds: c.minBirds ?? null,
  minPer: c.minPer,
  deliveryEvery: c.deliveryEvery,
  termsDays: c.termsDays,
  startDate: c.startDate,
  endDate: c.endDate,
  reviewOn: c.reviewOn ?? null,
  notes: c.notes,
  document: c.document ? { url: c.document.url, name: c.document.name } : null,
  status: contractStatus(c, today),
  terminatedOn: c.terminatedOn ?? null,
  pendingChange: pending,
});

export async function customerNames(businessId: string) {
  const customers = await CustomerModel.find({ businessId }, { name: 1 }).setOptions({ withDeleted: true }).lean();
  return new Map(customers.map((c) => [String(c._id), c.name]));
}
