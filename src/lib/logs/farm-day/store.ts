import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type FarmDayFinished } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { type Category, USE_OF } from "@/lib/inventory/rules";
import { ruleOf, shareWeights, splitExactly } from "@/lib/inventory/share-rules";
import { batchesOver } from "@/lib/inventory/sharing";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";

/** What finished of one item, and where it goes: each batch's share, or the store's own when no batch had birds. */
export type Finished = { itemId: Types.ObjectId; name: string; shares: { batchId: string | null; quantity: number }[] };

const bad = (message: string) => new HttpError(400, "invalid_log", message, "finished");

/**
 * What finished in the store that day, checked and shared before anything is saved (Phase 14's
 * sharing): feed by what each batch's birds eat for their age and number, charcoal to the batches
 * still brooding, shavings and the rest by birds. Only what the store counts (not drugs, vaccines,
 * eggs or equipment). The shares add up exactly to what finished.
 */
export async function finishedUse(farmId: string, date: string, finished: FarmDayFinished[]): Promise<Finished[]> {
  if (!finished.length) return [];
  const ids = finished.map((f) => f.itemId).filter((id) => Types.ObjectId.isValid(id));
  const items = await InventoryItemModel.find({ farmId, _id: { $in: ids } }, { name: 1, category: 1 }).lean();
  const batches = await batchesOver(farmId, [date]);
  return finished.map((f) => {
    const item = items.find((i) => String(i._id) === f.itemId);
    if (!item || USE_OF[item.category as Category] !== "counted")
      throw bad("Choose what finished from the store: feed, shavings, charcoal and the like.");
    if (typeof f.quantity !== "number" || !Number.isFinite(f.quantity) || f.quantity <= 0 || f.quantity > 100_000)
      throw bad(`Say how much ${item.name} finished.`);
    const weights = shareWeights(ruleOf({ category: item.category as Category, name: item.name }), batches, [date]);
    const shares = [...splitExactly(f.quantity, weights)].map(([batchId, quantity]) => ({ batchId, quantity }));
    return {
      itemId: item._id,
      name: item.name,
      shares: shares.length ? shares : [{ batchId: null, quantity: f.quantity }],
    };
  });
}

/**
 * Takes what finished off the store, inside the day's transaction: a usage on each batch for its
 * share, marked with the farm's day, so batch costs include it and the next count only corrects what
 * wasn't said. The day saved again takes back what it took and takes it afresh.
 */
export async function saveFinished(
  session: ClientSession,
  actor: CurrentUser,
  dayId: Types.ObjectId,
  date: string,
  finished: Finished[],
) {
  const before = await StockMovementModel.find({
    farmId: actor.farmId,
    "source.kind": "farm-day",
    "source.id": dayId,
  }).session(session);
  for (const m of before) {
    m.$session(session);
    await m.softDelete();
  }
  const lines = finished.flatMap((f) =>
    f.shares.map((s) => ({
      farmId: actor.farmId,
      createdBy: actor.id,
      itemId: f.itemId,
      type: "usage" as const,
      date,
      quantity: -s.quantity,
      unitCostKobo: null,
      batchId: s.batchId ? new Types.ObjectId(s.batchId) : null,
      source: { kind: "farm-day" as const, id: dayId },
      sharedFrom: s.batchId ? date : null,
      notes: "Finished, from the farm's day",
    })),
  );
  if (lines.length) await StockMovementModel.create(lines, { session, ordered: true });
}
