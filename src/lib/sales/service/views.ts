import "server-only";

import { type ChickLine, type EggLine, type OrderInput, type OrderLine, type OrderStatus } from "../rules";
import { BatchModel } from "@/models/batch";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";

export type OrderView = OrderInput & {
  id: string;
  version: number;
  number: string;
  customerName: string;
  contract: { id: string; number: string } | null;
  status: OrderStatus;
  totalKobo: number;
  deliveredOn: string | null;
  invoiceId: string | null;
  /** Money is paid on its invoice, or its invoice bills other orders too: it can't be changed here. */
  locked: boolean;
  /** Each line's batch code, for showing. */
  batchCodes: Record<string, string>;
  /** The farms its birds come from (its batch lines' farms), oldest farm first; none when it sells no batch. */
  farmIds: string[];
  /** Booked by the farm, or by the customer on the order page (with how to reach them). */
  source: "farm" | "online";
  contact: { name: string; phone: string; email: string; business: string; delivery: boolean; address: string } | null;
};

/** As stored: every field has a default, so nothing is missing. */
export type Doc = {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  contractId?: unknown;
  deliveryDate: string;
  lines: (Omit<OrderLine, "batchId"> & { batchId: unknown })[];
  eggLines?: EggLine[];
  chickLines?: ChickLine[];
  deliveryKobo: number;
  totalKobo: number;
  notes: string;
  status: OrderStatus;
  deliveredOn?: string | null;
  invoiceId?: unknown;
  source: "farm" | "online";
  contact: OrderView["contact"];
};

type Names = {
  customers: Map<string, string>;
  batches: Map<string, string>;
  /** Each batch's farm. */
  batchFarms: Map<string, string>;
  contracts: Map<string, string>;
  /** Invoices with money paid on them, or billing more than one order. */
  locked: Set<string>;
};

const view = (o: Doc, names: Names): OrderView => ({
  id: String(o._id),
  version: o.__v,
  number: o.number,
  customerId: String(o.customerId),
  customerName: names.customers.get(String(o.customerId)) ?? "A removed customer",
  contract: o.contractId ? { id: String(o.contractId), number: names.contracts.get(String(o.contractId)) ?? "" } : null,
  deliveryDate: o.deliveryDate,
  lines: o.lines.map((l) => ({
    batchId: String(l.batchId),
    birds: l.birds,
    weightGrams: l.weightGrams,
    weighed: l.weighed !== false,
    priceKobo: l.priceKobo,
    pricing: l.pricing,
  })),
  eggLines: (o.eggLines ?? []).map((l) => ({ trays: l.trays, priceKobo: l.priceKobo })),
  chickLines: (o.chickLines ?? []).map((l) => ({ chicks: l.chicks, priceKobo: l.priceKobo })),
  deliveryKobo: o.deliveryKobo,
  totalKobo: o.totalKobo,
  notes: o.notes,
  status: o.status,
  deliveredOn: o.deliveredOn ?? null,
  invoiceId: o.invoiceId ? String(o.invoiceId) : null,
  locked: o.status === "invoiced" || (!!o.invoiceId && names.locked.has(String(o.invoiceId))),
  batchCodes: Object.fromEntries(o.lines.map((l) => [String(l.batchId), names.batches.get(String(l.batchId)) ?? "?"])),
  farmIds: [
    ...new Set(o.lines.map((l) => names.batchFarms.get(String(l.batchId))).filter((f): f is string => !!f)),
  ].sort(),
  source: o.source,
  contact: o.contact,
});

async function namesFor(businessId: string, docs: Doc[]): Promise<Names> {
  const ids = (key: (d: Doc) => unknown[]) => [...new Set(docs.flatMap(key).filter(Boolean).map(String))];
  const [customers, batches, contracts, invoices] = await Promise.all([
    CustomerModel.find({ businessId, _id: { $in: ids((d) => [d.customerId]) } }, { name: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    BatchModel.find({ businessId, _id: { $in: ids((d) => d.lines.map((l) => l.batchId)) } }, { code: 1, farmId: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    ContractModel.find({ businessId, _id: { $in: ids((d) => [d.contractId]) } }, { number: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    InvoiceModel.find(
      { businessId, _id: { $in: ids((d) => [d.invoiceId]) }, state: { $ne: "void" } },
      { paidKobo: 1, orderIds: 1 },
    ).lean(),
  ]);
  return {
    customers: new Map(customers.map((c) => [String(c._id), c.name])),
    batches: new Map(batches.map((b) => [String(b._id), b.code])),
    batchFarms: new Map(batches.filter((b) => b.farmId).map((b) => [String(b._id), String(b.farmId)])),
    contracts: new Map(contracts.map((c) => [String(c._id), c.number])),
    locked: new Set(invoices.filter((i) => i.paidKobo > 0 || i.orderIds.length > 1).map((i) => String(i._id))),
  };
}

export const views = async (businessId: string, docs: Doc[]) => {
  const names = await namesFor(businessId, docs);
  return docs.map((d) => view(d, names));
};
