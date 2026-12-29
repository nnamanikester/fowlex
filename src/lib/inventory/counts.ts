import "server-only";

import { Types } from "mongoose";

import { costOf, OPENING_PAYMENTS, recordMovement, stockLevels } from "./movements";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { type PageAsk, type Paged, PAGE_SIZE, pagedOf, skipOf } from "@/lib/paging";
import { isCountDay } from "./count-left";
import { countShares } from "./sharing";
import { raiseStoreCheck } from "./store-check";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockCountModel } from "@/models/stock-count";
import { StockMovementModel } from "@/models/stock-movement";
import { StoreCheckModel } from "@/models/store-check";
import { requestIdOf, sentBefore } from "@/lib/offline/once";
import { countedAtOf, movedSince } from "./counted-at";

/** A line of a count as it's checked: what was counted, what Fowlex expected then, and the difference. */
export type CountLineView = {
  itemId: string;
  name: string;
  unit: string;
  counted: number;
  expected: number;
  /** Counted less expected: more than expected when positive, missing when negative. */
  difference: number;
  /** Already put right in stock: less than expected applies when it's counted (Phase 14). */
  applied: boolean;
};
export type CountView = {
  id: string;
  version: number;
  date: string;
  countedByName: string;
  status: "waiting" | "applied" | "discarded";
  lines: CountLineView[];
};

/** Kept to the thousandth, like stock movements. */
const round = (x: number) => Math.round(x * 1000) / 1000;
const bad = (field: string, message: string) => new HttpError(400, "invalid_count", message, field);

type Doc = {
  _id: unknown;
  __v?: number;
  date: string;
  countedByName?: string;
  status: CountView["status"];
  lines: { itemId: unknown; counted: number; expected: number; applied?: boolean }[];
};
const view = (c: Doc, items: Map<string, { name: string; unit: string }>): CountView => ({
  id: String(c._id),
  version: c.__v ?? 0,
  date: c.date,
  countedByName: c.countedByName ?? "",
  status: c.status,
  lines: c.lines.map((l) => {
    const item = items.get(String(l.itemId));
    return {
      itemId: String(l.itemId),
      name: item?.name ?? "An item no longer in stock",
      unit: item?.unit ?? "piece",
      counted: l.counted,
      expected: l.expected,
      difference: round(l.counted - l.expected),
      applied: l.applied ?? false,
    };
  }),
});
const itemNames = async (farmId: string, ids?: string[]) =>
  new Map(
    (await InventoryItemModel.find({ farmId, ...(ids && { _id: { $in: ids } }) }, { name: 1, unit: 1 }).lean()).map(
      (i) => [String(i._id), { name: i.name, unit: i.unit }],
    ),
  );

/**
 * Records a walk round the store: what was counted of each thing, with what Fowlex had on hand
 * then. Less than expected is what was used, and comes off stock at once, without an owner (Phase
 * 14: nobody measures feed as they use it, they count what's left). More than expected waits to be
 * checked, so an owner or manager says where it came from. A count sent again (a phone back online,
 * the same `requestId`) is kept once.
 */
export async function submitCount(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
): Promise<CountView> {
  await connectDb();
  const rid = requestIdOf(input.requestId);
  if (rid) {
    const sent = await sentBefore(StockCountModel, { farmId: actor.farmId }, rid);
    if (sent) return view(sent as unknown as Doc, await itemNames(actor.farmId));
  }
  const date = input.date === undefined || input.date === "" ? today : input.date;
  if (typeof date !== "string" || !isISODate(date)) throw bad("date", "Choose the day.");
  if (date > today) throw bad("date", "That's in the future.");
  const raw = input.lines;
  if (!Array.isArray(raw) || !raw.length) throw bad("lines", "Count at least one thing.");
  if (raw.length > 500) throw bad("lines", "That's more things than the store holds.");
  const seen = new Set<string>();
  for (const l of raw as Record<string, unknown>[]) {
    const ok =
      typeof l?.itemId === "string" &&
      Types.ObjectId.isValid(l.itemId) &&
      typeof l.counted === "number" &&
      Number.isFinite(l.counted) &&
      l.counted >= 0 &&
      l.counted <= 10_000_000;
    if (!ok) throw bad("lines", "Enter how many of each thing you counted.");
    if (seen.has(l.itemId as string)) throw bad("lines", "Each thing once.");
    seen.add(l.itemId as string);
  }
  const items = await InventoryItemModel.find({ farmId: actor.farmId, _id: { $in: [...seen] } }, { _id: 1 }).lean();
  if (items.length !== seen.size) throw bad("lines", "Count things in your store.");
  const levels = await stockLevels(actor.farmId);
  // What was there then: the store as it stood when it was counted, not when it arrived.
  const countedAt = countedAtOf(input.countedAt);
  const since = await movedSince(actor.farmId, [...seen], countedAt);
  try {
    const [doc] = await StockCountModel.create([
      {
        farmId: actor.farmId,
        createdBy: actor.id,
        countedByName: actor.name,
        date,
        countedAt,
        lines: (raw as { itemId: string; counted: number }[]).map((l) => ({
          itemId: new Types.ObjectId(l.itemId),
          counted: round(l.counted),
          expected: round((levels.get(l.itemId)?.onHand ?? 0) - (since.get(l.itemId) ?? 0)),
        })),
        clientRequestId: rid,
      },
    ]);
    return view((await takeShortfalls(actor, doc, today)) as unknown as Doc, await itemNames(actor.farmId));
  } catch (error) {
    // Sent twice at once.
    if ((error as { code?: number }).code !== 11000 || !rid) throw error;
    const sent = await sentBefore(StockCountModel, { farmId: actor.farmId }, rid);
    return view(sent as unknown as Doc, await itemNames(actor.farmId));
  }
}

/**
 * Puts right at once what a count found short: each thing counted below what the store showed
 * comes off stock as the count's own difference (marked with the count, so throwing it away takes
 * it back). Things that match need nothing. The count is done unless something was found over.
 */
async function takeShortfalls(actor: CurrentUser, doc: InstanceType<typeof StockCountModel>, today: string) {
  const id = String(doc._id);
  const levels = await stockLevels(actor.farmId);
  for (const line of doc.lines) {
    if (line.applied || line.counted > line.expected) continue;
    const itemId = String(line.itemId);
    // Only the difference found applies, whatever moved since it was counted.
    const used = round(line.expected - line.counted);
    // Shared across the batches that had birds (Phase 14.3): a usage line on each, at the store's
    // cost, marked with this count. What can't be shared (no birds, a logged or batch-only item)
    // is the count's own difference, as before.
    const shares = used > 0 ? await countShares(actor, { itemId, day: doc.date, used, countId: id }) : [];
    if (shares.length && !(await StockMovementModel.exists({ farmId: actor.farmId, itemId, "source.id": doc._id })))
      await withTransaction(async (session) => {
        await StockMovementModel.create(
          shares.map((s) => ({
            farmId: actor.farmId,
            createdBy: actor.id,
            itemId: line.itemId,
            type: "usage",
            date: doc.date,
            quantity: -s.quantity,
            unitCostKobo: null,
            batchId: new Types.ObjectId(s.batchId),
            source: { kind: "count", id: doc._id },
            sharedFrom: s.from,
            notes: `Shared from ${doc.countedByName || "someone"}'s count`,
          })),
          { session, ordered: true },
        );
      });
    // More gone than the birds could use: an owner checks the store (Phase 14.5).
    if (shares.length) await raiseStoreCheck(actor, { countId: id, itemId, day: doc.date, used });
    else if (used > 0)
      await recordMovement(
        actor,
        {
          itemId,
          type: "count",
          date: doc.date,
          counted: Math.max(0, round(line.counted + ((levels.get(itemId)?.onHand ?? 0) - line.expected))),
          notes: `Store count by ${doc.countedByName || "someone"}`,
          requestId: `count-${id}-${itemId}`,
        },
        today,
        { countId: id },
      );
    line.applied = true;
  }
  if (doc.lines.every((l) => l.applied))
    doc.set({ status: "applied", decidedByName: doc.countedByName, decidedAt: new Date() });
  await doc.save();
  return doc.toObject();
}

/** How many counts are waiting to be checked (for the menu's badge). */
export async function waitingCountTotal(farmId: string) {
  await connectDb();
  return StockCountModel.countDocuments({ farmId, status: "waiting" });
}

/** A page of the counts waiting to be checked, newest first, with how many wait in all. */
export async function waitingCounts(
  farmId: string,
  ask: PageAsk = { page: 1, size: PAGE_SIZE },
): Promise<Paged<CountView>> {
  await connectDb();
  const filter = { farmId, status: "waiting" as const };
  const [docs, total] = await Promise.all([
    StockCountModel.find(filter).sort({ date: -1, _id: -1 }).skip(skipOf(ask)).limit(ask.size).lean(),
    StockCountModel.countDocuments(filter),
  ]);
  if (!docs.length) return pagedOf([], total, ask);
  const ids = [...new Set(docs.flatMap((d) => d.lines.map((l) => String(l.itemId))))];
  const items = await itemNames(farmId, ids);
  return pagedOf(
    docs.map((d) => view(d as unknown as Doc, items)),
    total,
    ask,
  );
}

async function load(actor: CurrentUser, id: string, version: unknown, { done = false } = {}) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await StockCountModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That count doesn't exist any more.");
  if (doc.status !== "waiting" && !(done && doc.status === "applied"))
    throw new HttpError(
      409,
      "decided",
      `This count was already ${doc.status === "applied" ? "put right" : "thrown away"}.`,
    );
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", "Someone else checked this count just now. Open it again.");
  return doc;
}

/**
 * Puts the stock right from a count: a stock count for each thing that differed. Only the
 * difference found when it was counted is applied, so anything used or bought since still counts.
 * For each thing found over what was expected, `extras` says where it came from: bought and not
 * recorded (with what one cost and how it was paid, so it goes into spending) or miscounted before.
 */
export async function applyCount(
  actor: CurrentUser,
  id: string,
  input: { version?: unknown; extras?: unknown },
  today = lagosToday(),
): Promise<CountView> {
  const doc = await load(actor, id, input.version);
  const extras = (input.extras && typeof input.extras === "object" ? input.extras : {}) as Record<
    string,
    Record<string, unknown>
  >;
  // What a count found short came off when it was counted: only what's left is put right now.
  const differing = doc.lines.filter((l) => !l.applied && round(l.counted - l.expected) !== 0);
  // Every gain needs its answer before anything is recorded.
  for (const l of differing) {
    if (l.counted <= l.expected) continue;
    const e = extras[String(l.itemId)];
    if (e?.extra !== "bought" && e?.extra !== "miscounted")
      throw bad(`extras.${l.itemId}`, "Say where each extra came from: bought, or miscounted before.");
    if (e.extra === "bought") {
      if (!costOf(e, round(l.counted - l.expected), 1)) throw bad(`extras.${l.itemId}`, "Enter what it cost.");
      if (!OPENING_PAYMENTS.includes(e.paidBy as (typeof OPENING_PAYMENTS)[number]))
        throw bad(`extras.${l.itemId}`, "Choose how it was paid, or that it's still owed.");
    }
  }
  const levels = await stockLevels(actor.farmId);
  for (const l of differing) {
    const itemId = String(l.itemId);
    const now = levels.get(itemId)?.onHand ?? 0;
    const e = extras[itemId] ?? {};
    await recordMovement(
      actor,
      {
        itemId,
        type: "count",
        date: doc.date,
        // What was counted, moved on by whatever changed since: only the difference applies.
        counted: Math.max(0, round(l.counted + (now - l.expected))),
        notes: `Store count by ${doc.countedByName || "someone"}`,
        ...(l.counted > l.expected && {
          extra: e.extra,
          ...(e.extra === "bought" && { unitCostKobo: e.unitCostKobo, totalKobo: e.totalKobo, paidBy: e.paidBy }),
        }),
        // Once per count and item, if it's sent again after a failure part way.
        requestId: `count-${id}-${itemId}`,
      },
      today,
      l.counted < l.expected ? { countId: id } : null,
    );
  }
  for (const l of doc.lines) l.applied = true;
  doc.set({ status: "applied", decidedByName: actor.name, decidedAt: new Date() });
  await doc.save();
  return view(doc.toObject() as unknown as Doc, await itemNames(actor.farmId));
}

/**
 * Throws a count away (miscounted, or counted twice): whatever it took off stock goes back, so
 * stock is as if it was never counted. A count that's done can be thrown away too, unless an owner
 * put right something found over (that's a purchase now: change it there).
 */
export async function discardCount(actor: CurrentUser, id: string, input: { version?: unknown }) {
  const doc = await load(actor, id, input.version, { done: true });
  if (doc.status === "applied" && doc.lines.some((l) => l.counted > l.expected))
    throw new HttpError(
      409,
      "decided",
      "This count was already put right, with what was found over. Change the purchase or count again.",
    );
  await withTransaction(async (session) => {
    const taken = await StockMovementModel.find({
      farmId: actor.farmId,
      "source.kind": "count",
      "source.id": doc._id,
    }).session(session);
    for (const m of taken) {
      m.$session(session);
      await m.softDelete();
    }
    // Its store checks go with it.
    for (const c of await StoreCheckModel.find({ farmId: actor.farmId, countId: doc._id }).session(session)) {
      c.$session(session);
      await c.softDelete();
    }
    doc.$session(session);
    doc.set({ status: "discarded", decidedByName: actor.name, decidedAt: new Date() });
    await doc.save();
  });
}

/** The weekday (0 Sunday) the farm's phone reminder asks for the count (Phase 14). */
export async function setCountDay(actor: CurrentUser, day: unknown) {
  if (!isCountDay(day)) throw bad("day", "Choose a day of the week.");
  await connectDb();
  await FarmModel.updateOne({ _id: actor.farmId }, { $set: { countDay: day } });
  return { countDay: day };
}

/** The farm's count reminder day (0 Sunday). */
export async function countDayOf(farmId: string) {
  await connectDb();
  const farm = await FarmModel.findOne({ _id: farmId }, { countDay: 1 }).lean();
  return farm?.countDay ?? 0;
}
