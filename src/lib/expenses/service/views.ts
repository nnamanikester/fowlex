import "server-only";

import { type Approval, type ExpenseInput, type PaymentStatus } from "../rules";

export type ExpenseView = Omit<ExpenseInput, "amountKobo"> & {
  id: string;
  /** The farm it's charged to; null when the whole business shares it. */
  farmId: string | null;
  version: number;
  number: string;
  amountKobo: number;
  paymentStatus: PaymentStatus;
  paidOn: string | null;
  /** Only approved expenses count; a rejected one carries the owner's reason. */
  approval: Approval;
  approvalNote: string;
  /** Fowlex recorded it itself (a Paystack fee): it changes with its transfer, not by hand. */
  automatic: boolean;
  /** A batch's chicks: its cost and hatchery change with the batch, not here. */
  fromBatch: boolean;
  /** Bought for a health record: its cost changes there. */
  fromHealth: boolean;
  /** Equipment: counted as depreciation over its life. */
  capital: boolean;
  /** What the business paid Fowlex: its category, farm and notes change here; it stays on record. */
  fromSubscription: boolean;
  createdAt: string;
};

export type Doc = {
  _id: unknown;
  __v?: number;
  farmId?: unknown;
  number: string;
  date: string;
  category: string;
  description?: string;
  supplierId?: unknown;
  payeeName?: string;
  payeeBank?: { bankCode: string; bankName?: string; accountNumber: string; accountName: string } | null;
  batchId?: unknown;
  hatchery?: boolean;
  lines?: { itemId: unknown; quantity: number; unitCostKobo: number; totalKobo?: number | null; bulk?: boolean }[];
  deliveryKobo?: number;
  amountKobo: number;
  method: ExpenseInput["method"];
  paymentStatus: PaymentStatus;
  paidOn?: string | null;
  approval?: Approval;
  approvalNote?: string;
  notes?: string;
  receipt?: { url: string; name?: string } | null;
  source?: { kind?: string | null };
  capital?: boolean;
  createdAt?: Date;
};
export const view = (e: Doc): ExpenseView => ({
  id: String(e._id),
  version: e.__v ?? 0,
  number: e.number,
  date: e.date,
  category: e.category,
  description: e.description ?? "",
  supplierId: e.supplierId ? String(e.supplierId) : null,
  payeeName: e.payeeName ?? "",
  payeeBank: e.payeeBank
    ? {
        bankCode: e.payeeBank.bankCode,
        bankName: e.payeeBank.bankName ?? "",
        accountNumber: e.payeeBank.accountNumber,
        accountName: e.payeeBank.accountName,
      }
    : null,
  batchId: e.batchId ? String(e.batchId) : null,
  farmId: e.farmId ? String(e.farmId) : null,
  hatchery: e.hatchery ?? false,
  lines: (e.lines ?? []).map((l) => ({
    itemId: String(l.itemId),
    quantity: l.quantity,
    unitCostKobo: l.unitCostKobo,
    totalKobo: l.totalKobo ?? null,
    bulk: l.bulk ?? false,
  })),
  deliveryKobo: e.deliveryKobo ?? 0,
  amountKobo: e.amountKobo,
  method: e.method,
  paymentStatus: e.paymentStatus,
  paidOn: e.paidOn ?? null,
  approval: e.approval ?? "approved",
  approvalNote: e.approvalNote ?? "",
  notes: e.notes ?? "",
  receipt: e.receipt ? { url: e.receipt.url, name: e.receipt.name ?? "" } : null,
  automatic: e.source?.kind === "payout-fee",
  fromBatch: e.source?.kind === "batch",
  fromHealth: e.source?.kind === "health",
  capital: e.capital ?? false,
  fromSubscription: e.source?.kind === "subscription",
  createdAt: (e.createdAt ?? new Date(0)).toISOString(),
});

export const between = (from?: string, to?: string) =>
  from || to ? { date: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};
