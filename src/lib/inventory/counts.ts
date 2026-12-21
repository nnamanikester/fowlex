import "server-only";

import { Types } from "mongoose";

import { OPENING_PAYMENTS, recordMovement, stockLevels } from "./movements";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { type PageAsk, type Paged, PAGE_SIZE, pagedOf, skipOf } from "@/lib/paging";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockCountModel } from "@/models/stock-count";

/** A line of a count as it's checked: what was counted, what Fowlex expected then, and the difference. */
export type CountLineView = {
  itemId: string;
  name: string;
  unit: string;
  counted: number;
  expected: number;
  /** Counted less expected: more than expected when positive, missing when negative. */
  difference: number;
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
  lines: { itemId: unknown; counted: number; expected: number }[];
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
 * then. It waits to be checked; nothing changes in stock yet. A count sent again (a phone back
 * online, the same `requestId`) is kept once.
 */
export async function submitCount(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
): Promise<CountView> {
  await connectDb();
  const rid = typeof input.requestId === "string" && /^[\w-]{8,64}$/.test(input.requestId) ? input.requestId : null;
  if (rid) {
    const sent = await StockCountModel.findOne({ farmId: actor.farmId, clientRequestId: rid }).lean();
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
  try {
    const [doc] = await StockCountModel.create([
      {
        farmId: actor.farmId,
        createdBy: actor.id,
        countedByName: actor.name,
        date,
        lines: (raw as { itemId: string; counted: number }[]).map((l) => ({
          itemId: new Types.ObjectId(l.itemId),
          counted: round(l.counted),
          expected: levels.get(l.itemId)?.onHand ?? 0,
        })),
        clientRequestId: rid,
      },
    ]);
    return view(doc.toObject() as unknown as Doc, await itemNames(actor.farmId));
  } catch (error) {
    // Sent twice at once.
    if ((error as { code?: number }).code !== 11000 || !rid) throw error;
    const sent = await StockCountModel.findOne({ farmId: actor.farmId, clientRequestId: rid }).lean();
    return view(sent as unknown as Doc, await itemNames(actor.farmId));
  }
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

async function load(actor: CurrentUser, id: string, version: unknown) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await StockCountModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That count doesn't exist any more.");
  if (doc.status !== "waiting")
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
  const differing = doc.lines.filter((l) => round(l.counted - l.expected) !== 0);
  // Every gain needs its answer before anything is recorded.
  for (const l of differing) {
    if (l.counted <= l.expected) continue;
    const e = extras[String(l.itemId)];
    if (e?.extra !== "bought" && e?.extra !== "miscounted")
      throw bad(`extras.${l.itemId}`, "Say where each extra came from: bought, or miscounted before.");
    if (e.extra === "bought") {
      if (typeof e.unitCostKobo !== "number" || !Number.isInteger(e.unitCostKobo) || e.unitCostKobo <= 0)
        throw bad(`extras.${l.itemId}`, "Enter what one cost.");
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
          ...(e.extra === "bought" && { unitCostKobo: e.unitCostKobo, paidBy: e.paidBy }),
        }),
        // Once per count and item, if it's sent again after a failure part way.
        requestId: `count-${id}-${itemId}`,
      },
      today,
    );
  }
  doc.set({ status: "applied", decidedByName: actor.name, decidedAt: new Date() });
  await doc.save();
  return view(doc.toObject() as unknown as Doc, await itemNames(actor.farmId));
}

/** Throws a count away (miscounted, or counted twice): nothing changes in stock. */
export async function discardCount(actor: CurrentUser, id: string, input: { version?: unknown }) {
  const doc = await load(actor, id, input.version);
  doc.set({ status: "discarded", decidedByName: actor.name, decidedAt: new Date() });
  await doc.save();
}
