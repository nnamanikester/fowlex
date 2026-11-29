import "server-only";

import { Types } from "mongoose";

import { batchKpis } from "@/lib/batches/kpis";
import { listBatches, type BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { monthBounds, monthOverhead } from "@/lib/finance/overhead";
import { batchesPnl } from "@/lib/finance/pnl";
import { listLogs } from "@/lib/logs/service";
import { farmPrices } from "@/lib/shop/service";
import { pickPrice, type Projection, projectBatch, type ProjectionPrice } from "./batch-projection";
import { ContractModel } from "@/models/contract";
import { InventoryItemModel } from "@/models/inventory-item";
import { SalesOrderModel } from "@/models/sales-order";
import { StockMovementModel } from "@/models/stock-movement";

/**
 * What a kg of feed costs: feed bought (or counted in) over the last 90 days, by weight; all the
 * feed ever bought when none was lately. Null when the farm has no feed with a weight to price.
 */
export async function feedKoboPerKg(farmId: string, today: string): Promise<number | null> {
  await connectDb();
  const items = await InventoryItemModel.find({ farmId, category: "feed", unitKg: { $gt: 0 } }, { unitKg: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const kgOf = new Map(items.map((i) => [String(i._id), i.unitKg!]));
  const bought = await StockMovementModel.find(
    { farmId, itemId: { $in: [...kgOf.keys()] }, type: { $in: ["purchase", "opening"] }, unitCostKobo: { $gt: 0 } },
    { itemId: 1, date: 1, quantity: 1, unitCostKobo: 1 },
  ).lean();
  const lately = bought.filter((m) => m.date >= addDays(today, -90));
  const use = lately.length ? lately : bought;
  const kg = use.reduce((n, m) => n + m.quantity * kgOf.get(String(m.itemId))!, 0);
  return kg > 0 ? Math.round(use.reduce((n, m) => n + m.quantity * m.unitCostKobo!, 0) / kg) : null;
}

/** The price to project sales at (see `pickPrice`). */
export async function projectionPrice(farmId: string, today: string): Promise<ProjectionPrice | null> {
  await connectDb();
  const [contracts, orders, list] = await Promise.all([
    ContractModel.find(
      { farmId, status: "active", startDate: { $lte: today }, endDate: { $gte: today } },
      { pricing: 1, priceKobo: 1 },
    ).lean(),
    SalesOrderModel.find(
      {
        farmId,
        status: { $in: ["delivered", "invoiced"] },
        deliveryDate: { $gte: addDays(today, -30), $lte: today },
      },
      { lines: 1 },
    ).lean(),
    farmPrices(farmId),
  ]);
  return pickPrice(
    contracts,
    orders.flatMap((o) => o.lines),
    list,
  );
}

/**
 * The farm's shared costs a day: last month's (rent, power, salaried staff, depreciation…) over its
 * days; this month's so far when last month had none.
 */
export async function sharedKoboPerDay(farmId: string, today: string) {
  const month = today.slice(0, 7);
  const last = monthBounds(addDays(`${month}-01`, -1).slice(0, 7));
  const before = await monthOverhead(farmId, last.from.slice(0, 7), today);
  if (before.totalKobo > 0) return before.totalKobo / Number(last.to.slice(8));
  const now = await monthOverhead(farmId, month, today);
  return now.totalKobo / Number(today.slice(8, 10));
}

export type BatchProjection = Projection & {
  batchId: string;
  code: string;
  houseName: string;
  liveBirds: number;
  ageDays: number;
};

export type Projections = {
  batches: BatchProjection[];
  price: ProjectionPrice | null;
  feedKoboPerKg: number | null;
  sharedKoboPerDay: number;
};

/** Every growing batch's projection to its sale, soonest sale first. */
export async function batchProjections(farmId: string, today: string): Promise<Projections> {
  await connectDb();
  // Broilers heading to sale; layers aren't sold by weight (their eggs are forecast in phase 10).
  const growing = (await listBatches(farmId, today)).filter(
    (b) => b.type !== "layer" && (b.phase === "active" || b.phase === "selling") && b.liveBirds > 0,
  );
  const [price, feed, shared, pnls, logs] = await Promise.all([
    projectionPrice(farmId, today),
    feedKoboPerKg(farmId, today),
    sharedKoboPerDay(farmId, today),
    growing.length ? batchesPnl(farmId, "accrual", today) : Promise.resolve([]),
    Promise.all(growing.map((b) => listLogs(farmId, b.id))),
  ]);
  const live = growing.reduce((n, b) => n + b.liveBirds, 0);
  const batches = growing.map((b, i) => {
    // Every batch has a row: batchesPnl covers them all.
    const p = pnls.find((r) => r.batchId === b.id)!;
    const k = batchKpis(b, logs[i]);
    return {
      batchId: b.id,
      code: b.code,
      houseName: b.houseName,
      liveBirds: b.liveBirds,
      ageDays: b.ageDays,
      ...projectBatch(
        {
          ...inputOf(b),
          weighed: k.weighed && { age: k.weighed.age, grams: k.weighed.grams },
          fcr: k.fcr,
          incomeKobo: p.incomeKobo,
          costKobo: p.costKobo,
          feedKoboPerKg: feed,
          // Shared costs follow the birds: this batch's share of the birds on the farm.
          sharedKoboPerDay: (shared * b.liveBirds) / live,
          price,
        },
        today,
      ),
    };
  });
  batches.sort((a, b) => a.saleOn.localeCompare(b.saleOn) || a.code.localeCompare(b.code));
  return { batches, price, feedKoboPerKg: feed, sharedKoboPerDay: Math.round(shared) };
}

const inputOf = (b: BatchView) => ({
  placedOn: b.placedOn,
  ageAtPlacementDays: b.ageAtPlacementDays,
  targetSellAgeDays: b.targetSellAgeDays,
  targetWeightGrams: b.targetWeightGrams,
  placed: b.placed,
  liveBirds: b.liveBirds,
  lost: b.totals.deaths + b.totals.culls,
});

/** One batch's projection, or null when it isn't growing. */
export async function batchProjection(farmId: string, batchId: string, today: string) {
  if (!Types.ObjectId.isValid(batchId)) return null;
  return (await batchProjections(farmId, today)).batches.find((b) => b.batchId === batchId) ?? null;
}
