import "server-only";

import { Types } from "mongoose";

import { type BreakEven, breakEven } from "./break-even";
import { connectDb } from "@/lib/db";
import { costSheets, type CostSheet } from "@/lib/finance/batch-costs";
import { batchOverhead } from "@/lib/finance/overhead";
import type { FarmScope } from "@/lib/finance/scope";
import { today as lagosToday } from "@/lib/dates";
import { BatchModel } from "@/models/batch";
import { ledger } from "@/lib/inventory/stock";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { lineAmount } from "@/lib/sales/rules";
import { SalesOrderModel } from "@/models/sales-order";
import { StockMovementModel } from "@/models/stock-movement";

export type BatchCosts = {
  expenses: {
    id: string;
    number: string;
    date: string;
    description: string;
    category: string;
    amountKobo: number;
    approval: string;
    paymentStatus: string;
    /** Equipment: spread over its life (phase 8), so not counted here. */
    capital: boolean;
  }[];
  /** Stock it used (feed from logs, drugs), by item, at the average cost when used. */
  stock: {
    itemId: string;
    name: string;
    unit: string;
    quantity: number;
    /** Of the quantity, what counts shared to it (Phase 14.3), not logged or used by hand. */
    sharedQuantity: number;
    costKobo: number;
  }[];
  expensesKobo: number;
  stockKobo: number;
  totalKobo: number;
  /** Its share of the farm's shared costs (rent, power, salaried staff, depreciation), by bird-days. */
  sharedKobo: number;
  /** The direct costs by kind: chicks, feed, drugs and vaccines, labour, everything else. */
  byKind: CostSheet["byKind"];
  /** What its birds have sold for on orders delivered so far: what's already been made back. */
  soldKobo: number;
};

/**
 * What a batch has cost so far: expenses charged to it (approved, not equipment) and the stock it
 * used. Phase 8 adds its share of the farm's shared costs.
 */
export async function batchCosts(farm: FarmScope, batchId: string, today = lagosToday()): Promise<BatchCosts> {
  const { farmId } = farm;
  await connectDb();
  const empty = {
    expenses: [],
    stock: [],
    expensesKobo: 0,
    stockKobo: 0,
    totalKobo: 0,
    sharedKobo: 0,
    byKind: { chicks: 0, feed: 0, medication: 0, labour: 0, other: 0 },
    soldKobo: 0,
  };
  if (!Types.ObjectId.isValid(batchId)) return empty;
  const id = new Types.ObjectId(batchId);
  const [expenses, used, orders] = await Promise.all([
    ExpenseModel.find({ businessId: farm.businessId, batchId: id, approval: { $ne: "rejected" } })
      .sort({ date: -1, createdAt: -1 })
      .lean(),
    StockMovementModel.find({ farmId, batchId: id, quantity: { $lt: 0 } }, { itemId: 1 }).lean(),
    SalesOrderModel.find(
      { businessId: farm.businessId, status: { $in: ["delivered", "invoiced"] }, "lines.batchId": id },
      { lines: 1 },
    ).lean(),
  ]);
  // Only this batch's birds: an order may take birds from several batches, and eggs besides.
  const soldKobo = orders
    .flatMap((o) => o.lines)
    .filter((l) => l.batchId && id.equals(l.batchId))
    .reduce((n, l) => n + lineAmount(l), 0);

  // Cost each item's usage by replaying its whole ledger: usage leaves at the average of the day.
  const itemIds = [...new Set(used.map((m) => String(m.itemId)))];
  const [items, movements] = await Promise.all([
    InventoryItemModel.find({ farmId, _id: { $in: itemIds } }, { name: 1, unit: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    StockMovementModel.find({ farmId, itemId: { $in: itemIds } }).lean(),
  ]);
  const stock = items.map((item) => {
    const rows = ledger(
      movements
        .filter((m) => String(m.itemId) === String(item._id))
        .map((m) => ({
          id: String(m._id),
          type: m.type,
          date: m.date,
          quantity: m.quantity,
          unitCostKobo: m.unitCostKobo ?? null,
          costKobo: m.costKobo ?? null,
          createdAt: m.createdAt.toISOString(),
          batchId: m.batchId ? String(m.batchId) : null,
          shared: m.source?.kind === "count",
        })),
    ).rows.filter((r) => r.batchId === batchId && r.quantity < 0);
    return {
      itemId: String(item._id),
      name: item.name,
      unit: item.unit,
      quantity: Math.round(-rows.reduce((n, r) => n + r.quantity, 0) * 1000) / 1000,
      sharedQuantity: Math.round(rows.filter((r) => r.shared).reduce((n, r) => n - r.quantity, 0) * 1000) / 1000,
      costKobo: -rows.reduce((n, r) => n + r.valueKobo, 0),
    };
  });
  stock.sort((a, b) => b.costKobo - a.costKobo);

  const list = expenses.map((e) => ({
    id: String(e._id),
    number: e.number,
    date: e.date,
    description: e.description ?? "",
    category: e.category,
    amountKobo: e.amountKobo,
    approval: e.approval ?? "approved",
    paymentStatus: e.paymentStatus,
    capital: e.capital ?? false,
  }));
  // The totals are the cost sheet's, so the page and every report agree.
  const sheet = (await costSheets(farm, [batchId])).get(batchId)!;
  const batch = await BatchModel.findOne({ farmId, _id: id }, { placedOn: 1, closedOn: 1 }).lean();
  const sharedKobo = batch
    ? (
        await batchOverhead(farm, { id: batchId, placedOn: batch.placedOn, closedOn: batch.closedOn ?? null }, today)
      ).reduce((n, m) => n + m.shareKobo, 0)
    : 0;
  return {
    expenses: list,
    stock,
    expensesKobo: sheet.expensesKobo,
    stockKobo: sheet.stockKobo,
    totalKobo: sheet.totalKobo + sharedKobo,
    sharedKobo,
    byKind: sheet.byKind,
    soldKobo,
  };
}

/** The break-even price of each batch given (ids to prices), from its costs and sales so far. */
export async function breakEvens(
  farm: FarmScope,
  batches: { id: string; liveBirds: number; totals: { lastWeight: { grams: number } | null } }[],
  today = lagosToday(),
): Promise<Record<string, BreakEven>> {
  const priced = await Promise.all(
    batches.map(async (b) => {
      const costs = await batchCosts(farm, b.id, today);
      return [
        b.id,
        breakEven({
          costKobo: costs.totalKobo,
          soldKobo: costs.soldKobo,
          liveBirds: b.liveBirds,
          weightGrams: b.totals.lastWeight?.grams ?? null,
        }),
      ] as const;
    }),
  );
  return Object.fromEntries(priced);
}
