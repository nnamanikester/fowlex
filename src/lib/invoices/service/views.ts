import "server-only";

import { type InvoiceLine, type InvoiceState, type InvoiceStatus, invoiceStatus } from "../rules";
import { today as lagosToday } from "@/lib/dates";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { SalesOrderModel } from "@/models/sales-order";

export type InvoiceView = {
  id: string;
  version: number;
  number: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  orderIds: string[];
  /** The farms its birds came from (its orders' batch lines' farms); none when it bills no batch. */
  farmIds: string[];
  lines: InvoiceLine[];
  issueDate: string;
  dueDate: string;
  subtotalKobo: number;
  discountKobo: number;
  vatRateBps: number | null;
  vatKobo: number;
  totalKobo: number;
  paidKobo: number;
  balanceKobo: number;
  notes: string;
  state: InvoiceState;
  status: InvoiceStatus;
  sentAt: string | null;
  sentTo: string;
  voidReason: string;
};

/** As stored: every field has a default, so nothing is missing. */
export type Doc = {
  _id: unknown;
  __v: number;
  number: string;
  customerId: unknown;
  orderIds: unknown[];
  lines: { orderId: unknown; description: string; amountKobo: number }[];
  issueDate: string;
  dueDate: string;
  subtotalKobo: number;
  discountKobo: number;
  vatRateBps: number | null;
  vatKobo: number;
  totalKobo: number;
  paidKobo: number;
  notes: string;
  state: InvoiceState;
  sentAt: Date | null;
  sentTo: string;
  voidReason: string;
};

type Customers = Map<string, { name: string; email: string }>;

const view = (i: Doc, customers: Customers, today: string, farms: Map<string, string[]>): InvoiceView => {
  const c = customers.get(String(i.customerId));
  const paid = i.paidKobo;
  return {
    id: String(i._id),
    version: i.__v,
    number: i.number,
    customerId: String(i.customerId),
    customerName: c?.name ?? "A removed customer",
    customerEmail: c?.email ?? "",
    orderIds: i.orderIds.map(String),
    farmIds: [...new Set(i.orderIds.flatMap((id) => farms.get(String(id)) ?? []))].sort(),
    lines: i.lines.map((l) => ({
      orderId: l.orderId ? String(l.orderId) : null,
      description: l.description,
      amountKobo: l.amountKobo,
    })),
    issueDate: i.issueDate,
    dueDate: i.dueDate,
    subtotalKobo: i.subtotalKobo,
    discountKobo: i.discountKobo,
    vatRateBps: i.vatRateBps,
    vatKobo: i.vatKobo,
    totalKobo: i.totalKobo,
    paidKobo: paid,
    balanceKobo: i.state === "void" ? 0 : Math.max(0, i.totalKobo - paid),
    notes: i.notes,
    state: i.state,
    status: invoiceStatus({ state: i.state, totalKobo: i.totalKobo, paidKobo: paid, dueDate: i.dueDate }, today),
    sentAt: i.sentAt ? i.sentAt.toISOString() : null,
    sentTo: i.sentTo,
    voidReason: i.voidReason,
  };
};

async function customersOf(businessId: string, ids: unknown[]): Promise<Customers> {
  const docs = await CustomerModel.find(
    { businessId, _id: { $in: [...new Set(ids.map(String))] } },
    { name: 1, email: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  return new Map(docs.map((c) => [String(c._id), { name: c.name, email: c.email }]));
}

/** Each order's farms: those of the batches its lines sell from. */
async function farmsByOrder(businessId: string, orderIds: unknown[]): Promise<Map<string, string[]>> {
  const orders = await SalesOrderModel.find(
    { businessId, _id: { $in: [...new Set(orderIds.map(String))] } },
    { "lines.batchId": 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const batches = await BatchModel.find(
    { businessId, _id: { $in: [...new Set(orders.flatMap((o) => o.lines.map((l) => String(l.batchId))))] } },
    { farmId: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const farmOf = new Map(batches.map((b) => [String(b._id), String(b.farmId)]));
  return new Map(
    orders.map((o) => [
      String(o._id),
      o.lines.map((l) => farmOf.get(String(l.batchId))).filter((f): f is string => !!f),
    ]),
  );
}

export const views = async (businessId: string, docs: Doc[], today = lagosToday()) => {
  const [customers, farms] = await Promise.all([
    customersOf(
      businessId,
      docs.map((d) => d.customerId),
    ),
    farmsByOrder(
      businessId,
      docs.flatMap((d) => d.orderIds),
    ),
  ]);
  return docs.map((d) => view(d, customers, today, farms));
};
