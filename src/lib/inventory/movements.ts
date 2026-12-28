import "server-only";

import type { ClientSession } from "mongoose";
import { Types } from "mongoose";

import { type Category, CATEGORY_LABELS, quantity as formatQuantity, nameKey, type Unit, USE_OF } from "./rules";
import { undoTransfer } from "./transfers";
import { ledger, type LedgerRow, type Movement, type MovementType, type StockLevel } from "./stock";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { TRAY } from "@/lib/logs/rules";
import { connectDb } from "@/lib/db";
import { createExpense } from "@/lib/expenses/service";
import { BatchModel } from "@/models/batch";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";
import { requestIdOf, sentBefore } from "@/lib/offline/once";
import { countedAtOf, movedSince } from "./counted-at";

export type MovementView = Movement & {
  batchId: string | null;
  source: { kind: "daily-log" | "purchase" | "health" | "sales-order" | "count"; id: string } | null;
  notes: string;
  /** Moved to (out) or from (in) another farm of the business, and that farm's name. */
  transfer: { farmId: string; farm: string } | null;
};

type Doc = {
  _id: unknown;
  itemId: unknown;
  type: MovementType;
  date: string;
  quantity: number;
  unitCostKobo?: number | null;
  costKobo?: number | null;
  batchId?: unknown;
  source?: { kind?: string | null; id?: unknown };
  notes?: string;
  transfer?: { id?: unknown; farmId?: unknown } | null;
  createdAt?: Date;
};
const view = (m: Doc): MovementView => ({
  id: String(m._id),
  type: m.type,
  date: m.date,
  quantity: m.quantity,
  unitCostKobo: m.unitCostKobo ?? null,
  costKobo: m.costKobo ?? null,
  createdAt: (m.createdAt ?? new Date(0)).toISOString(),
  batchId: m.batchId ? String(m.batchId) : null,
  source:
    m.source?.kind && m.source.id
      ? {
          kind: m.source.kind as "daily-log" | "purchase" | "health" | "sales-order" | "count",
          id: String(m.source.id),
        }
      : null,
  notes: m.notes ?? "",
  transfer: m.transfer?.farmId ? { farmId: String(m.transfer.farmId), farm: "" } : null,
});

/** An item's movements, newest first, each with its cost and the balance after it. */
export async function listMovements(farmId: string, itemId: string): Promise<LedgerRow<MovementView>[]> {
  await connectDb();
  if (!Types.ObjectId.isValid(itemId)) return [];
  const docs = await StockMovementModel.find({ farmId, itemId }).lean();
  const rows = docs.map((d) => view(d as unknown as Doc));
  // Stock moved between farms says which farm it went to or came from.
  const farmIds = [...new Set(rows.flatMap((r) => (r.transfer ? [r.transfer.farmId] : [])))];
  if (farmIds.length) {
    const farms = await FarmModel.find({ _id: { $in: farmIds } }, { name: 1 }).lean();
    const names = new Map(farms.map((f) => [String(f._id), f.name]));
    for (const r of rows) if (r.transfer) r.transfer.farm = names.get(r.transfer.farmId) ?? "another farm";
  }
  return ledger(rows).rows.reverse();
}

/** Stock on hand and value for each item with movements. */
export async function stockLevels(farmId: string): Promise<Map<string, StockLevel>> {
  await connectDb();
  const docs = await StockMovementModel.find({ farmId }).lean();
  const byItem = new Map<string, MovementView[]>();
  for (const d of docs) {
    const key = String(d.itemId);
    byItem.set(key, [...(byItem.get(key) ?? []), view(d as unknown as Doc)]);
  }
  return new Map([...byItem].map(([id, movements]) => [id, ledger(movements).level]));
}

async function loadItem(farmId: string, itemId: unknown) {
  const item =
    typeof itemId === "string" && Types.ObjectId.isValid(itemId)
      ? await InventoryItemModel.findOne({ _id: itemId, farmId }).lean()
      : null;
  if (!item) throw new HttpError(400, "invalid_movement", "Choose an item on the farm.", "itemId");
  return item;
}

const bad = (field: string, message: string) => new HttpError(400, "invalid_movement", message, field);

/**
 * Records stock by hand: opening stock (what's already on the shelf, with its cost), usage
 * (optionally charged to a batch), or a count (`counted` units found, recorded as the difference).
 */
/** How stock already on hand was paid for: paid (cash, a transfer, POS) or still owed. */
export const OPENING_PAYMENTS = ["cash", "transfer", "pos", "later"] as const;
type OpeningPayment = (typeof OPENING_PAYMENTS)[number];

/**
 * What stock bought cost, as a purchase line's price: what it all cost (`totalKobo`, as the guided
 * flows ask it) or what one cost (`unitCostKobo`), at least `least` kobo. Null when neither is given
 * as whole kobo.
 */
export function costOf(input: Record<string, unknown>, quantity: number, least: number) {
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= least;
  if (input.totalKobo !== undefined && input.totalKobo !== null)
    return ok(input.totalKobo)
      ? { totalKobo: input.totalKobo, unitCostKobo: Math.floor(input.totalKobo / quantity + 0.5) }
      : null;
  return ok(input.unitCostKobo) ? { unitCostKobo: input.unitCostKobo } : null;
}

export async function recordMovement(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
  /** A count's own difference (Phase 14): the store count it came from, so throwing it away takes it back. */
  from: { countId: string } | null = null,
): Promise<MovementView | null> {
  await connectDb();
  // Sent again (a phone back online): the record it made the first time.
  const rid = requestIdOf(input.requestId);
  const earlier = await sentBefore(StockMovementModel, { farmId: actor.farmId }, rid);
  if (earlier) return view(earlier as unknown as Doc);
  const item = await loadItem(actor.farmId, input.itemId);
  const type = input.type;
  const date = input.date === undefined || input.date === "" ? today : input.date;
  if (typeof date !== "string" || !isISODate(date)) throw bad("date", "Choose the day.");
  if (date > today) throw bad("date", "That's in the future.");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : "";
  const amount = input.quantity;
  const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 10_000_000;

  let quantity: number;
  let batchId: Types.ObjectId | null = null;
  if (type === "opening") {
    if (!positive(amount)) throw bad("quantity", "Enter how many are on hand.");
    const cost = costOf(input, amount, 0);
    if (!cost) throw bad("unitCostKobo", "Enter what one cost, so its value is known.");
    // Stock on hand was bought with money: it's recorded as the purchase it was, so it shows in
    // spending (paid, or owed to whoever sold it) and the books add up.
    const method = input.paidBy;
    if (!OPENING_PAYMENTS.includes(method as OpeningPayment))
      throw bad("paidBy", "Choose how it was paid, or that it's still owed.");
    const { expense } = await createExpense(
      actor,
      {
        date,
        lines: [{ itemId: String(item._id), quantity: amount, ...cost }],
        method,
        supplierId: input.supplierId || null,
        notes: notes || "Stock on hand when it was first recorded",
      },
      { requestId: rid ?? undefined },
      today,
    );
    const bought = await StockMovementModel.findOne({ "source.kind": "purchase", "source.id": expense.id }).lean();
    return view(bought as unknown as Doc);
  } else if (type === "usage") {
    // Drugs and vaccines are given to one batch through its health record, so the dose and the
    // days before the birds can go for meat are kept (Phase 14).
    if (USE_OF[item.category as Category] === "batch")
      throw bad("itemId", "Drugs and vaccines are given through a batch's health record, so the dose is kept.");
    if (!positive(amount)) throw bad("quantity", "Enter how many were used.");
    quantity = -amount;
    if (input.batchId) {
      const batch =
        typeof input.batchId === "string" && Types.ObjectId.isValid(input.batchId)
          ? await BatchModel.findOne({ _id: input.batchId, farmId: actor.farmId }).lean()
          : null;
      if (!batch) throw bad("batchId", "Choose a batch on the farm.");
      if (batch.status === "closed") throw new HttpError(409, "closed", `${batch.code} is closed.`, "batchId");
      batchId = batch._id;
    }
  } else if (type === "count") {
    const counted = input.counted;
    if (typeof counted !== "number" || !Number.isFinite(counted) || counted < 0 || counted > 10_000_000)
      throw bad("counted", "Enter how many you counted.");
    const level = (await stockLevels(actor.farmId)).get(String(item._id));
    // What was there then: what moved after it was counted (on a phone with no signal) stays.
    const since = await movedSince(actor.farmId, [String(item._id)], countedAtOf(input.countedAt));
    const then = (level?.onHand ?? 0) - (since.get(String(item._id)) ?? 0);
    quantity = Math.round((counted - then) * 1000) / 1000;
    // Nothing to record when the count matches.
    if (quantity === 0) return null;
    // More than expected: bought and never recorded (a purchase, in spending), or miscounted before.
    if (quantity > 0) {
      if (input.extra !== "bought" && input.extra !== "miscounted")
        throw bad("extra", "Say where the extra came from: bought, or miscounted before.");
      if (input.extra === "bought") {
        const cost = costOf(input, quantity, 1);
        if (!cost) throw bad("unitCostKobo", "Enter what it cost.");
        if (!OPENING_PAYMENTS.includes(input.paidBy as OpeningPayment))
          throw bad("paidBy", "Choose how it was paid, or that it's still owed.");
        const { expense } = await createExpense(
          actor,
          {
            date,
            lines: [{ itemId: String(item._id), quantity, ...cost }],
            method: input.paidBy,
            notes: notes || `Found in a count of ${formatQuantity(counted, item.unit)}: bought, not recorded then`,
          },
          { requestId: rid ?? undefined },
          today,
        );
        const bought = await StockMovementModel.findOne({ "source.kind": "purchase", "source.id": expense.id }).lean();
        return view(bought as unknown as Doc);
      }
    }
  } else throw bad("type", "Choose opening stock, usage or a count.");

  const doc = await StockMovementModel.create({
    farmId: actor.farmId,
    createdBy: actor.id,
    itemId: item._id,
    type: type === "count" ? "adjustment" : type,
    date,
    quantity,
    unitCostKobo: null,
    batchId,
    notes: notes || (type === "count" ? `Counted ${formatQuantity(input.counted as number, item.unit)}` : ""),
    clientRequestId: rid,
    ...(from && { source: { kind: "count", id: new Types.ObjectId(from.countId) } }),
  });
  return view(doc.toObject() as unknown as Doc);
}

/** Removes a movement made by hand. One made by a log or purchase changes with that record. */
export async function deleteMovement(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await StockMovementModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That stock record doesn't exist any more.");
  // Stock moved between farms: both farms go back to how they were.
  if (doc.transfer?.id) return undoTransfer(doc.transfer.id);
  if (doc.source?.id)
    throw new HttpError(
      409,
      "has_source",
      doc.source.kind === "daily-log"
        ? "This came from a daily log. Change the log instead."
        : doc.source.kind === "health"
          ? "This came from a health record. Change it there."
          : doc.source.kind === "sales-order"
            ? "This came from a sales order. Change the order instead."
            : doc.source.kind === "count"
              ? "This came from a store count. Throw the count away instead."
              : "This came from a purchase. Change the purchase instead.",
    );
  await doc.softDelete();
}

/**
 * Keeps a daily log's stock in step: the kg of feed and the other things used leave stock, charged
 * to the log's batch, and a layer flock's good eggs come in as trays. Run inside the log's
 * transaction; editing the log moves them again, deleting it takes them back.
 */
export async function syncLogFeed(
  session: ClientSession,
  actor: CurrentUser,
  log: {
    id: string;
    batchId: string;
    date: string;
    feedKg: number;
    feedItemId: string | null;
    supplies?: { itemId: string; quantity: number }[];
    eggs?: { collected: number; cracked: number } | null;
  },
) {
  const source = { "source.kind": "daily-log" as const, "source.id": new Types.ObjectId(log.id) };
  const existing = await StockMovementModel.find({ farmId: actor.farmId, ...source }).session(session);
  // What the log moves: its feed (kg into the item's unit) and every other thing used, out; and a
  // layer flock's good eggs, in, as trays.
  const wanted = new Map<string, { quantity: number; type: "usage" | "laid" }>();
  const takeOut = (itemId: string, used: number) =>
    wanted.set(itemId, { quantity: (wanted.get(itemId)?.quantity ?? 0) - used, type: "usage" });
  if (log.feedItemId && log.feedKg > 0) {
    const feed = await InventoryItemModel.findOne({ _id: log.feedItemId, farmId: actor.farmId })
      .session(session)
      .lean();
    if (feed) takeOut(String(feed._id), log.feedKg / (feed.unit === "kg" ? 1 : (feed.unitKg ?? 1)));
  }
  for (const s of log.supplies ?? []) if (s.quantity > 0) takeOut(s.itemId, s.quantity);
  const good = log.eggs ? log.eggs.collected - log.eggs.cracked : 0;
  if (good > 0) wanted.set(await eggItemId(session, actor), { quantity: good / TRAY, type: "laid" });
  for (const m of existing) if (!wanted.has(String(m.itemId))) await m.softDelete();
  for (const [itemId, { quantity, type }] of wanted) {
    const values = {
      date: log.date,
      quantity: Math.round(quantity * 1000) / 1000,
      batchId: new Types.ObjectId(log.batchId),
      type,
    };
    const keep = existing.find((m) => String(m.itemId) === itemId);
    if (keep) {
      keep.set(values);
      await keep.save();
    } else
      await StockMovementModel.create(
        [
          {
            ...values,
            farmId: actor.farmId,
            createdBy: actor.id,
            itemId: new Types.ObjectId(itemId),
            source: { kind: "daily-log", id: new Types.ObjectId(log.id) },
          },
        ],
        { session },
      );
  }
}

/**
 * A stock item by name, made the first time a log uses something the store doesn't list (a vaccine
 * given, feed from a bag never recorded), so whatever is used is counted. It starts empty: using it
 * takes it below zero, and it asks for the purchase to be recorded (with what it cost) until it is.
 * A name already taken by another kind of thing gets the kind added ("Starter (feed)").
 */
export async function stockItem(
  session: ClientSession | null,
  actor: Pick<CurrentUser, "farmId" | "id">,
  want: { name: string; category: Category; unit: Unit; unitKg?: number | null; logDaily?: boolean },
) {
  const find = (name: string) =>
    InventoryItemModel.findOne({ farmId: actor.farmId, nameKey: nameKey(name) })
      .session(session)
      .lean();
  let name = want.name.trim().slice(0, 60) || CATEGORY_LABELS[want.category];
  let found = await find(name);
  if (found && found.category !== want.category) {
    name = `${name.slice(0, 50)} (${CATEGORY_LABELS[want.category].toLowerCase()})`;
    found = await find(name);
  }
  if (found) return found;
  try {
    const [item] = await InventoryItemModel.create(
      [
        {
          farmId: actor.farmId,
          createdBy: actor.id,
          name,
          nameKey: nameKey(name),
          category: want.category,
          unit: want.unit,
          unitKg: want.unitKg ?? null,
          logDaily: want.logDaily ?? false,
          notes: "Added by a daily log: record its purchase so what it cost counts.",
        },
      ],
      { session },
    );
    return item.toObject();
  } catch (error) {
    // Made by another log a moment ago.
    if ((error as { code?: number }).code !== 11000) throw error;
    return (await find(name))!;
  }
}

/**
 * The farm's egg stock, counted in trays of 30: the first eggs item (not archived), or one made
 * the first time eggs are laid or sold, so nobody has to set it up.
 */
export async function eggItemId(session: ClientSession | null, actor: Pick<CurrentUser, "farmId" | "id">) {
  const found = await InventoryItemModel.findOne({ farmId: actor.farmId, category: "eggs", archived: { $ne: true } })
    .sort({ _id: 1 })
    .session(session)
    .lean();
  if (found) return String(found._id);
  const [item] = await InventoryItemModel.create(
    [
      {
        farmId: actor.farmId,
        createdBy: actor.id,
        name: "Eggs",
        nameKey: nameKey("Eggs"),
        category: "eggs",
        unit: "tray",
      },
    ],
    { session },
  );
  return String(item._id);
}

/**
 * Day-old chicks the farm hatched, counted one by one: the item named so, made the first time
 * chicks hatch. Placed in a batch or sold on an order, they leave it.
 */
export async function chickItemId(session: ClientSession | null, actor: Pick<CurrentUser, "farmId" | "id">) {
  const name = "Day-old chicks";
  const found = await InventoryItemModel.findOne({ farmId: actor.farmId, nameKey: nameKey(name) })
    .session(session)
    .lean();
  if (found) return String(found._id);
  const [item] = await InventoryItemModel.create(
    [{ farmId: actor.farmId, createdBy: actor.id, name, nameKey: nameKey(name), category: "chicks", unit: "bird" }],
    { session },
  );
  return String(item._id);
}

/** Day-old chicks in stock, counting those `orderId` already took as still there. */
export async function chicksInStock(farmId: string, orderId?: unknown) {
  await connectDb();
  const item = await InventoryItemModel.findOne({ farmId, nameKey: nameKey("Day-old chicks") }).lean();
  if (!item) return 0;
  const moves = await StockMovementModel.find({ farmId, itemId: item._id }, { quantity: 1, source: 1 }).lean();
  return moves
    .filter((m) => !(orderId && m.source?.kind === "sales-order" && String(m.source.id) === String(orderId)))
    .reduce((n, m) => n + m.quantity, 0);
}

/** Takes a deleted log's feed back off its batch. */
export async function dropLogFeed(session: ClientSession, actor: CurrentUser, logId: string) {
  const existing = await StockMovementModel.find({
    farmId: actor.farmId,
    "source.kind": "daily-log" as const,
    "source.id": new Types.ObjectId(logId),
  }).session(session);
  for (const m of existing) await m.softDelete();
}

/**
 * Keeps what an order takes from one stock item in step: once it's delivered, `quantity` leaves the
 * item on the day it went; changed, cancelled or deleted, it follows (or comes back). `find` gives
 * the item if there is one; `make` makes it the first time something leaves it.
 */
async function syncOrderStock(
  actor: Pick<CurrentUser, "farmId" | "id">,
  order: { _id: unknown; number: string; status: string; deliveredOn?: string | null },
  quantity: number,
  find: () => Promise<string | null>,
  make: () => Promise<string>,
) {
  await connectDb();
  const id = new Types.ObjectId(String(order._id));
  const source = { "source.kind": "sales-order" as const, "source.id": id };
  const found = await find();
  const existing = found
    ? await StockMovementModel.findOne({ farmId: actor.farmId, ...source, itemId: new Types.ObjectId(found) })
    : null;
  const out = (order.status === "delivered" || order.status === "invoiced") && quantity > 0;
  if (!out) {
    if (existing) await existing.softDelete();
    return;
  }
  const itemId = found ?? (await make());
  const values = { date: order.deliveredOn!, quantity: -quantity, itemId: new Types.ObjectId(itemId) };
  if (existing) {
    existing.set(values);
    await existing.save();
  } else
    await StockMovementModel.create({
      ...values,
      farmId: actor.farmId,
      createdBy: actor.id,
      type: "sold",
      source: { kind: "sales-order", id },
      notes: order.number,
    });
}

/** Keeps an order's trays of eggs in step with the egg stock. */
export async function syncOrderEggs(
  actor: Pick<CurrentUser, "farmId" | "id">,
  order: { _id: unknown; number: string; status: string; deliveredOn?: string | null; trays: number },
) {
  const find = async () => {
    const item = await InventoryItemModel.findOne(
      { farmId: actor.farmId, category: "eggs", archived: { $ne: true } },
      { _id: 1 },
    )
      .sort({ _id: 1 })
      .lean();
    return item ? String(item._id) : null;
  };
  await syncOrderStock(actor, order, order.trays, find, () => eggItemId(null, actor));
}

/** Keeps an order's day-old chicks in step with the chicks in stock. */
export async function syncOrderChicks(
  actor: Pick<CurrentUser, "farmId" | "id">,
  order: { _id: unknown; number: string; status: string; deliveredOn?: string | null; chicks: number },
) {
  const find = async () => {
    const item = await InventoryItemModel.findOne(
      { farmId: actor.farmId, nameKey: nameKey("Day-old chicks") },
      { _id: 1 },
    ).lean();
    return item ? String(item._id) : null;
  };
  await syncOrderStock(actor, order, order.chicks, find, () => chickItemId(null, actor));
}

/** Trays of eggs in stock, counting those `orderId` already took as still there. */
export async function eggTraysInStock(farmId: string, orderId?: unknown) {
  await connectDb();
  const item = await InventoryItemModel.findOne({ farmId, category: "eggs", archived: { $ne: true } })
    .sort({ _id: 1 })
    .lean();
  if (!item) return 0;
  const moves = await StockMovementModel.find({ farmId, itemId: item._id }, { quantity: 1, source: 1 }).lean();
  return (
    Math.round(
      moves
        .filter((m) => !(orderId && m.source?.kind === "sales-order" && String(m.source.id) === String(orderId)))
        .reduce((n, m) => n + m.quantity, 0) * 1000,
    ) / 1000
  );
}
