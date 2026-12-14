import "server-only";

import { Types } from "mongoose";

import { CHECKABLE, type Gap, type GapKind, PAID_WAYS, type PaidWay } from "./rules";
import { formatNaira } from "@/lib/money";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { chickCostKobo } from "@/lib/batches/rules";
import { priceCocks, recordBatchChicks } from "@/lib/batches/service";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { assertCategory } from "@/lib/expenses/categories-service";
import { createExpense } from "@/lib/expenses/service";
import { quantity as formatQuantity, type Unit } from "@/lib/inventory/rules";
import { stockLevels } from "@/lib/inventory/movements";
import type { EntryCategory } from "@/lib/balance/rules";
import { paystackMode } from "@/lib/paystack/client";
import { AssetModel } from "@/models/asset";
import { BalanceEntryModel } from "@/models/balance-entry";
import { BatchModel } from "@/models/batch";
import { CheckedRecordModel } from "@/models/checked-record";
import { nextSequence } from "@/models/counter";
import { DailyLogModel } from "@/models/daily-log";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";

const day = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** Money that left Paystack outside Fowlex and is spending (not a refund, not a fee Fowlex booked). */
const PAYSTACK_SPENDING = ["transfer", "transfer_fee", "service_charge", "other"];

/**
 * Everything in the farm's records (its stock, batches and feed) and the business's
 * (its equipment and Paystack balance) that cost money with no expense behind it, newest first within each kind;
 * less what the owner marked as checked. Each comes with what's known to fix it.
 */
export async function findGaps({ businessId, farmId }: Pick<CurrentUser, "businessId" | "farmId">): Promise<Gap[]> {
  await connectDb();
  const fid = new Types.ObjectId(farmId);
  const [items, movements, levels, assets, batches, entries, charged, logs, waiting, checked] = await Promise.all([
    InventoryItemModel.find({ farmId }, { name: 1, unit: 1 }).setOptions({ withDeleted: true }).lean(),
    StockMovementModel.find({
      farmId,
      $or: [{ type: "opening" }, { type: "adjustment", quantity: { $gt: 0 } }],
    })
      .sort({ date: -1 })
      .lean(),
    stockLevels(farmId),
    AssetModel.find({ businessId, expenseId: null }).sort({ purchasedOn: -1 }).lean(),
    BatchModel.find({ farmId, hatchedFrom: null }).sort({ placedOn: -1 }).lean(),
    BalanceEntryModel.find({
      businessId,
      mode: paystackMode() as "live" | "test" | "simulated",
      direction: "debit",
      channel: "paystack",
      category: { $in: PAYSTACK_SPENDING as EntryCategory[] },
    })
      .sort({ occurredAt: -1 })
      .lean(),
    ExpenseModel.find({ businessId, "source.kind": { $in: ["batch", "paystack-charge"] } }, { source: 1 }).lean(),
    DailyLogModel.aggregate<{ _id: Types.ObjectId; kg: number; logs: number }>([
      { $match: { farmId: fid, deletedAt: null, feedItemId: null, feedKg: { $gt: 0 } } },
      { $group: { _id: "$batchId", kg: { $sum: "$feedKg" }, logs: { $sum: 1 } } },
    ]),
    ExpenseModel.find({ businessId, approval: "pending" }, { amountKobo: 1 }).lean(),
    CheckedRecordModel.find({ businessId }, { key: 1 }).lean(),
  ]);
  const done = new Set(checked.map((c) => c.key));
  const item = new Map(items.map((i) => [String(i._id), i]));
  const sourced = new Set(charged.map((e) => `${e.source!.kind}:${String(e.source!.id)}`));
  const q = (n: number, unit: string) => formatQuantity(n, unit as Unit);
  const gaps: Gap[] = [];

  for (const m of movements) {
    const it = item.get(String(m.itemId));
    if (!it) continue;
    if (m.type === "opening") {
      const cost = m.unitCostKobo ?? 0;
      gaps.push({
        key: `opening:${m._id}`,
        kind: "opening",
        title: `${q(m.quantity, it.unit)} of ${it.name}`,
        detail: cost
          ? `Opening stock at ${formatNaira(cost)} each, on ${day(m.date)}`
          : `Opening stock, on ${day(m.date)}`,
        date: m.date,
        amountKobo: Math.round(m.quantity * cost),
        quantity: m.quantity,
        unit: it.unit,
        unitCostKobo: cost || null,
        href: `/inventory/${it._id}`,
      });
    } else if (!m.source?.kind) {
      gaps.push({
        key: `gain:${m._id}`,
        kind: "gain",
        title: `${q(m.quantity, it.unit)} more ${it.name} found`,
        detail: `${m.notes || "A stock count"}, on ${day(m.date)}`,
        date: m.date,
        amountKobo: null,
        quantity: m.quantity,
        unit: it.unit,
        unitCostKobo: null,
        href: `/inventory/${it._id}`,
      });
    }
  }

  for (const [id, level] of levels) {
    const it = item.get(id);
    if (!it || level.onHand >= 0) continue;
    const short = Math.round(-level.onHand * 1000) / 1000;
    gaps.push({
      key: `short:${id}:${short}`,
      kind: "short",
      title: `${q(short, it.unit)} of ${it.name}`,
      detail: `Used beyond what the store had: it shows ${q(level.onHand, it.unit)}`,
      date: null,
      amountKobo: null,
      quantity: short,
      unit: it.unit,
      unitCostKobo: level.avgCostKobo,
      href: `/inventory/${id}`,
    });
  }

  for (const a of assets)
    gaps.push({
      key: `equipment:${a._id}`,
      kind: "equipment",
      title: a.name,
      detail: `Equipment bought on ${day(a.purchasedOn)}`,
      date: a.purchasedOn,
      amountKobo: a.costKobo,
      href: "/inventory/equipment",
    });

  for (const b of batches) {
    const cost = chickCostKobo({ ...b, bookedChicks: b.bookedChicks ?? null });
    if (cost > 0 && !sourced.has(`batch:${b._id}`))
      gaps.push({
        key: `chicks:${b._id}`,
        kind: "chicks",
        title: `${b.code}'s chicks`,
        detail: `Placed on ${day(b.placedOn)}`,
        date: b.placedOn,
        amountKobo: cost,
        href: `/batches/${b._id}`,
      });
    if (b.breeder && (b.cocks ?? 0) > 0 && !(b.pricePerCockKobo ?? 0))
      gaps.push({
        key: `cocks:${b._id}`,
        kind: "cocks",
        title: `${b.code}'s ${(b.cocks ?? 0).toLocaleString("en-NG")} cocks`,
        detail: `Placed with the hens on ${day(b.placedOn)}`,
        date: b.placedOn,
        amountKobo: null,
        quantity: b.cocks ?? 0,
        href: `/batches/${b._id}`,
      });
  }

  for (const e of entries) {
    if (sourced.has(`paystack-charge:${e._id}`)) continue;
    const on = lagosToday(e.occurredAt);
    gaps.push({
      key: `paystack:${e._id}`,
      kind: "paystack",
      title: e.description || "Paystack",
      detail: `${e.category === "transfer" ? "Sent from Paystack" : "Taken by Paystack"} on ${day(on)}`,
      date: on,
      amountKobo: e.amountKobo,
      href: "/finance/balance",
    });
  }

  const codes = new Map(batches.map((b) => [String(b._id), b.code]));
  for (const f of logs) {
    const kg = Math.round(f.kg * 10) / 10;
    gaps.push({
      key: `feed:${f._id}:${kg}`,
      kind: "feed",
      title: `${kg.toLocaleString("en-NG")} kg of feed for ${codes.get(String(f._id)) ?? "a batch"}`,
      detail: `In ${f.logs.toLocaleString("en-NG")} daily log${f.logs === 1 ? "" : "s"}, not from the store`,
      date: null,
      amountKobo: null,
      href: `/batches/${f._id}?tab=logs`,
    });
  }

  if (waiting.length)
    gaps.push({
      key: "waiting",
      kind: "waiting",
      title: `${waiting.length.toLocaleString("en-NG")} expense${waiting.length === 1 ? "" : "s"} waiting for approval`,
      detail: "Approve or reject them on the Expenses page",
      date: null,
      amountKobo: waiting.reduce((n, e) => n + e.amountKobo, 0),
      href: "/expenses?view=list&approval=waiting",
    });

  return gaps.filter((g) => !done.has(g.key));
}

const paidWay = (v: unknown): PaidWay => {
  if (!PAID_WAYS.includes(v as PaidWay))
    throw new HttpError(400, "invalid", "Choose how it was paid, or that it's still owed.", "paidBy");
  return v as PaidWay;
};
const gone = () => new HttpError(404, "not_found", "That's been put right already. Refresh to see what's left.");

/**
 * Records the expense a gap was missing. Stock becomes the purchase it was (the old record is
 * replaced by it, so the stock stays the same); equipment and chicks get their expense; cocks get
 * their price; money out of Paystack is booked for what it was. Sent twice, it's done once.
 */
export async function fixGap(actor: CurrentUser, key: string, input: Record<string, unknown>, today = lagosToday()) {
  await connectDb();
  const [kind, id] = key.split(":") as [GapKind, string | undefined];
  if (!id || !Types.ObjectId.isValid(id)) throw gone();
  const rid = `check-${kind}-${id}`;

  if (kind === "opening" || kind === "gain") {
    const m = await StockMovementModel.findOne({ _id: id, farmId: actor.farmId });
    if (!m || (kind === "opening" ? m.type !== "opening" : m.type !== "adjustment" || m.quantity <= 0)) throw gone();
    const unit = kind === "opening" && m.unitCostKobo ? m.unitCostKobo : input.unitCostKobo;
    if (typeof unit !== "number" || !Number.isSafeInteger(unit) || unit <= 0)
      throw new HttpError(400, "invalid", "Enter what one cost.", "unitCostKobo");
    const { expense } = await createExpense(
      actor,
      {
        date: m.date,
        lines: [{ itemId: String(m.itemId), quantity: m.quantity, unitCostKobo: unit }],
        method: paidWay(input.paidBy),
        batchId: m.batchId ? String(m.batchId) : null,
        notes:
          kind === "opening"
            ? "Opening stock, put in spending by the money check"
            : "Found in a count: bought, not recorded then",
      },
      { requestId: rid },
      today,
    );
    // The purchase holds this stock now: the old record goes, so it isn't counted twice.
    await m.softDelete();
    return expense;
  }

  if (kind === "short") {
    const itemId = id;
    const level = (await stockLevels(actor.farmId)).get(itemId);
    if (!level || level.onHand >= 0) throw gone();
    const unit = input.unitCostKobo;
    if (typeof unit !== "number" || !Number.isSafeInteger(unit) || unit <= 0)
      throw new HttpError(400, "invalid", "Enter what one cost.", "unitCostKobo");
    const date = typeof input.date === "string" && input.date ? input.date : today;
    const { expense } = await createExpense(
      actor,
      {
        date,
        lines: [{ itemId, quantity: Math.round(-level.onHand * 1000) / 1000, unitCostKobo: unit }],
        method: paidWay(input.paidBy),
        notes: "Bought and used before it was recorded: put in spending by the money check",
      },
      { requestId: `${rid}-${Math.round(-level.onHand * 1000)}` },
      today,
    );
    return expense;
  }

  if (kind === "equipment") {
    const a = await AssetModel.findOne({ _id: id, businessId: actor.businessId });
    if (!a || a.expenseId) throw gone();
    const { expense } = await createExpense(
      actor,
      {
        date: a.purchasedOn,
        category: "equipment",
        description: a.name,
        amountKobo: a.costKobo,
        method: paidWay(input.paidBy),
        notes: "Equipment added before its purchase was recorded",
      },
      { requestId: rid },
      today,
    );
    // Spread over its life as before, not counted again in a batch: it's capital.
    await ExpenseModel.updateOne({ _id: expense.id }, { $set: { capital: true } });
    a.expenseId = new Types.ObjectId(expense.id);
    await a.save();
    return expense;
  }

  if (kind === "chicks") return recordBatchChicks(actor, id, paidWay(input.paidBy), today);
  if (kind === "cocks") return priceCocks(actor, id, input.pricePerCockKobo, paidWay(input.paidBy), today);

  if (kind === "paystack") {
    const e = await BalanceEntryModel.findOne({ _id: id, businessId: actor.businessId, direction: "debit" }).lean();
    if (!e) throw gone();
    await assertCategory(actor.businessId, input.category, { forNew: false });
    const description = typeof input.description === "string" ? input.description.trim().slice(0, 200) : "";
    if (!description) throw new HttpError(400, "invalid", "Say what it was for.", "description");
    const on = lagosToday(e.occurredAt);
    const year = on.slice(0, 4);
    try {
      const doc = await ExpenseModel.create({
        farmId: actor.farmId,
        businessId: actor.businessId,
        createdBy: actor.id,
        number: `EXP-${year}-${String(await nextSequence(actor.businessId, `expense:${year}`)).padStart(4, "0")}`,
        date: on,
        category: input.category as string,
        description,
        payeeName: e.counterparty?.name ?? "",
        amountKobo: e.amountKobo,
        method: "paystack",
        paymentStatus: "paid",
        paidOn: on,
        source: { kind: "paystack-charge", id: e._id },
      });
      return { id: String(doc._id), number: doc.number };
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw gone();
      throw error;
    }
  }
  throw gone();
}

/** Marks a gap as fine as it is (a miscount, feed given not bought): it isn't shown again. */
export async function markChecked(actor: CurrentUser, key: string, note: unknown) {
  await connectDb();
  const kind = key.split(":")[0] as GapKind;
  if (!CHECKABLE.includes(kind)) throw new HttpError(400, "invalid", "That one needs putting right, not marking.");
  try {
    await CheckedRecordModel.create({
      businessId: actor.businessId,
      createdBy: actor.id,
      key,
      note: typeof note === "string" ? note.slice(0, 500) : "",
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}
