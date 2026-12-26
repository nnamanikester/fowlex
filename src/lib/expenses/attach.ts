import "server-only";

import { Types } from "mongoose";

import { bulkPot, shareBulk } from "./bulk";
import { categoryName } from "./categories";
import { listCategories } from "./categories-service";
import { CATEGORY_FOR_ITEM, describeLines, LIMITS } from "./rules";
import { getExpense } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import type { Category as ItemCategory } from "@/lib/inventory/rules";
import { ledger } from "@/lib/inventory/stock";
import { formatNaira } from "@/lib/money";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { PayoutModel } from "@/models/payout";
import { StockMovementModel } from "@/models/stock-movement";
import { SupplierModel } from "@/models/supplier";

/**
 * Stock used but never bought, put right by an expense already recorded ("₦10,000 of drugs and
 * vaccines"): the item is attached to it as a bulk line with the quantity used and no price, and
 * the expense becomes a stock purchase whose amount is shared across its bulk lines (bulk.ts). Its
 * amount never changes; the stock comes in at the shares, so what it cost reaches the batches that
 * used it as they used it, and the expense stops counting as a cost of its own (only its delivery
 * does, like any purchase): nothing is counted twice. docs/flows.md.
 */

/** How far back an expense can be found to attach to. */
export const ATTACH_DAYS = 90;
/** At most this many are offered, newest first. */
const MOST = 100;

export type AttachableExpense = {
  id: string;
  number: string;
  date: string;
  amountKobo: number;
  /** What its bulk lines can share: the amount less what's priced already and the delivery. */
  leftKobo: number;
  /** Its category's name, and its key. */
  category: string;
  categoryKey: string;
  /** The expense categories of the stock it already bought (CATEGORY_FOR_ITEM), to find the ones that fit. */
  boughtKinds: string[];
  description: string;
  /** Who was paid: a saved supplier's name, or the name typed. */
  payee: string;
  /** Already shared among things attached before. */
  bulkCount: number;
};

type ExpenseDoc = {
  _id: Types.ObjectId;
  number: string;
  date: string;
  category: string;
  description?: string;
  supplierId?: Types.ObjectId | null;
  payeeName?: string;
  amountKobo: number;
  deliveryKobo?: number;
  method: string;
  paymentStatus: string;
  approval?: string;
  capital?: boolean;
  farmId?: Types.ObjectId | null;
  source?: { kind?: string | null };
  lines?: { itemId: unknown; quantity: number; unitCostKobo: number; totalKobo?: number | null; bulk?: boolean }[];
};

const linesOf = (e: Pick<ExpenseDoc, "lines">) =>
  (e.lines ?? []).map((l) => ({
    itemId: String(l.itemId),
    quantity: l.quantity,
    unitCostKobo: l.unitCostKobo,
    totalKobo: l.totalKobo ?? null,
    bulk: l.bulk ?? false,
  }));
const potOf = (e: ExpenseDoc) =>
  bulkPot({ amountKobo: e.amountKobo, deliveryKobo: e.deliveryKobo ?? 0, lines: linesOf(e) });

/** Why an expense can't take stock attached to it; null when it can. */
function refusal(e: ExpenseDoc, farmId: string, paidOnline: boolean): HttpError | null {
  if (e.approval === "rejected")
    return new HttpError(409, "rejected", `${e.number} was rejected, so nothing can be added to it.`);
  if (e.source?.kind)
    return new HttpError(409, "automatic", `Fowlex keeps ${e.number} in step with where it came from. Choose another.`);
  if (e.capital) return new HttpError(409, "equipment", `${e.number} is equipment, not stock. Choose another.`);
  if (paidOnline || e.method === "paystack" || e.paymentStatus === "paying" || e.paymentStatus === "otp")
    return new HttpError(409, "has_payout", `${e.number} was paid through Paystack, so it stays as it is.`);
  if (e.farmId && String(e.farmId) !== farmId)
    return new HttpError(409, "other_farm", `${e.number} is another farm's. Choose one of this farm's.`);
  if (potOf(e) <= 0)
    return new HttpError(
      409,
      "nothing_left",
      `All of ${formatNaira(e.amountKobo)} on ${e.number} is already on what it bought, so nothing is left to share. Record this purchase on its own.`,
    );
  if ((e.lines?.length ?? 0) >= LIMITS.lines)
    return new HttpError(409, "too_many", `${e.number} already lists ${LIMITS.lines} things. Choose another.`);
  return null;
}

/** The expenses the farm in view could attach stock to: its own or shared, the last 90 days, newest first. */
export async function attachableExpenses(actor: CurrentUser, today = lagosToday()): Promise<AttachableExpense[]> {
  await connectDb();
  const docs = (await ExpenseModel.find({
    businessId: actor.businessId,
    date: { $gte: addDays(today, -ATTACH_DAYS), $lte: today },
    farmId: { $in: [new Types.ObjectId(actor.farmId), null] },
    approval: { $ne: "rejected" },
    "source.kind": null,
    capital: { $ne: true },
    method: { $ne: "paystack" },
    paymentStatus: { $nin: ["paying", "otp"] },
  })
    .sort({ date: -1, createdAt: -1 })
    .limit(MOST * 2)
    .lean()) as unknown as ExpenseDoc[];
  const [paid, categories, suppliers] = await Promise.all([
    PayoutModel.distinct("expenseId", {
      businessId: actor.businessId,
      expenseId: { $in: docs.map((d) => d._id) },
      status: { $in: ["pending", "otp", "success"] },
    }),
    listCategories(actor.businessId),
    SupplierModel.find(
      { businessId: actor.businessId, _id: { $in: docs.flatMap((d) => (d.supplierId ? [d.supplierId] : [])) } },
      { name: 1 },
    ).lean(),
  ]);
  const online = new Set(paid.map(String));
  const names = new Map(suppliers.map((s) => [String(s._id), s.name]));
  const bought = await InventoryItemModel.find(
    { farmId: actor.farmId, _id: { $in: docs.flatMap((d) => (d.lines ?? []).map((l) => l.itemId)) } },
    { category: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const kindOf = new Map(bought.map((i) => [String(i._id), CATEGORY_FOR_ITEM[i.category as ItemCategory]]));
  return docs
    .filter((d) => !refusal(d, actor.farmId, online.has(String(d._id))))
    .slice(0, MOST)
    .map((d) => ({
      id: String(d._id),
      number: d.number,
      date: d.date,
      amountKobo: d.amountKobo,
      leftKobo: potOf(d),
      category: categoryName(categories, d.category),
      categoryKey: d.category,
      boughtKinds: [
        ...new Set(
          (d.lines ?? []).flatMap((l) => (kindOf.has(String(l.itemId)) ? [kindOf.get(String(l.itemId))!] : [])),
        ),
      ],
      description: d.description ?? "",
      payee: d.supplierId ? (names.get(String(d.supplierId)) ?? "") : (d.payeeName ?? ""),
      bulkCount: (d.lines ?? []).filter((l) => l.bulk).length,
    }));
}

/**
 * What an item usually costs, leaving out one expense (the one it's being attached to, so sharing
 * again never feeds on its own shares): its last bought price, else its average cost; null when
 * nothing says.
 */
function usualPrice(
  movements: {
    _id: unknown;
    type: string;
    date: string;
    quantity: number;
    unitCostKobo?: number | null;
    costKobo?: number | null;
    createdAt: Date;
    source?: { kind?: string | null; id?: unknown } | null;
  }[],
  expenseId: string,
) {
  const others = movements.filter((m) => !(m.source?.kind === "purchase" && String(m.source.id) === expenseId));
  const bought = others
    .filter((m) => m.type === "purchase" && m.unitCostKobo)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (bought) return bought.unitCostKobo!;
  const { level } = ledger(
    others.map((m) => ({
      id: String(m._id),
      type: m.type as never,
      date: m.date,
      quantity: m.quantity,
      unitCostKobo: m.unitCostKobo ?? null,
      costKobo: m.costKobo ?? null,
      createdAt: m.createdAt.toISOString(),
    })),
  );
  return level.avgCostKobo || null;
}

/**
 * Attaches `quantity` of an item to an expense already recorded, with no price: the expense's bulk
 * lines (this one, and any attached before) share what's left of its amount by their usual prices,
 * and their stock comes in at those shares. The same item again adds to its line. Refused for an
 * expense that can't take it (rejected, Fowlex's own, equipment, paid through Paystack, another
 * farm's, or with nothing left to share).
 */
export async function attachToExpense(actor: CurrentUser, expenseId: string, input: Record<string, unknown>) {
  await connectDb();
  const doc = Types.ObjectId.isValid(expenseId)
    ? await ExpenseModel.findOne({ _id: expenseId, businessId: actor.businessId })
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That expense doesn't exist any more.");
  const quantity = input.quantity;
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 || quantity > LIMITS.quantity)
    throw new HttpError(400, "invalid_attach", "Say how many were bought.", "quantity");
  const item =
    typeof input.itemId === "string" && Types.ObjectId.isValid(input.itemId)
      ? await InventoryItemModel.findOne({ _id: input.itemId, farmId: actor.farmId }).lean()
      : null;
  if (!item) throw new HttpError(400, "invalid_attach", "Choose an item from this farm's stock.", "itemId");
  const plain = doc.toObject() as unknown as ExpenseDoc;
  const paidOnline = !!(await PayoutModel.exists({
    businessId: actor.businessId,
    expenseId: doc._id,
    status: { $in: ["pending", "otp", "success"] },
  }));
  const itemId = String(item._id);
  const lines = linesOf(plain);
  const already = lines.find((l) => l.bulk && l.itemId === itemId);
  // A new line for it counts against the limit; more of one already there doesn't.
  const problem = refusal(plain, actor.farmId, paidOnline);
  if (problem && !(already && problem.code === "too_many")) throw problem;

  if (already) already.quantity = Math.round((already.quantity + quantity) * 1000) / 1000;
  else lines.push({ itemId, quantity, unitCostKobo: 0, totalKobo: 0, bulk: true });
  const bulk = lines.filter((l) => l.bulk);

  // Each bulk item's movements on the farm: its usual price, and the day a new one went short.
  const movements = await StockMovementModel.find({
    farmId: actor.farmId,
    itemId: { $in: bulk.map((l) => new Types.ObjectId(l.itemId)) },
  }).lean();
  const ofItem = (id: string) => movements.filter((m) => String(m.itemId) === id);
  const shares = shareBulk(
    potOf(plain),
    bulk.map((l) => ({ quantity: l.quantity, priceKobo: usualPrice(ofItem(l.itemId), String(doc._id)) })),
  );
  bulk.forEach((l, i) => {
    l.totalKobo = shares[i];
    l.unitCostKobo = Math.floor(shares[i] / l.quantity + 0.5);
  });
  // Used before this was recorded: the stock came in by the day it ran short, so that usage is costed.
  const { level } = ledger(
    ofItem(itemId).map((m) => ({
      id: String(m._id),
      type: m.type,
      date: m.date,
      quantity: m.quantity,
      unitCostKobo: m.unitCostKobo ?? null,
      costKobo: m.costKobo ?? null,
      createdAt: m.createdAt.toISOString(),
    })),
  );
  const day = level.shortSince && level.shortSince < plain.date ? level.shortSince : plain.date;

  const names = new Map([[itemId, { name: item.name, unit: item.unit }]]);
  if (!plain.description?.trim()) {
    const known = await InventoryItemModel.find(
      { farmId: actor.farmId, _id: { $in: lines.map((l) => new Types.ObjectId(l.itemId)) } },
      { name: 1, unit: 1 },
    )
      .setOptions({ withDeleted: true })
      .lean();
    for (const k of known) names.set(String(k._id), { name: k.name, unit: k.unit });
  }

  try {
    await withTransaction(async (session) => {
      doc.$session(session);
      doc.set({
        lines,
        // Stock is a farm's: a shared expense becomes this farm's purchase.
        farmId: plain.farmId ?? new Types.ObjectId(actor.farmId),
        ...(!plain.description?.trim() && { description: describeLines(lines, names) }),
      });
      await doc.save();
      for (const l of bulk) {
        const moved = await StockMovementModel.findOne({
          farmId: actor.farmId,
          itemId: l.itemId,
          bulk: true,
          "source.kind": "purchase",
          "source.id": doc._id,
        }).session(session);
        if (moved) {
          moved.set({ quantity: l.quantity, unitCostKobo: l.unitCostKobo, costKobo: l.totalKobo });
          await moved.save({ session });
        } else
          await StockMovementModel.create(
            [
              {
                farmId: actor.farmId,
                createdBy: actor.id,
                itemId: l.itemId,
                type: "purchase",
                date: day,
                quantity: l.quantity,
                unitCostKobo: l.unitCostKobo,
                costKobo: l.totalKobo,
                bulk: true,
                batchId: doc.batchId ?? null,
                source: { kind: "purchase", id: doc._id },
              },
            ],
            { session },
          );
      }
    });
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", "Someone changed this expense just now. Try again.");
    throw error;
  }
  return (await getExpense(actor.businessId, String(doc._id)))!;
}
