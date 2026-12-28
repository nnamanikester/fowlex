import "server-only";

import { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { StockMovementModel } from "@/models/stock-movement";

/*
 * A count is what was there then (docs/offline.md, "Stock, the store count and the hatchery"): a
 * count taken on a phone with no signal and sent hours later carries the moment it was taken
 * (`countedAt`), and is checked against the store as it stood then, so it never undoes what was
 * recorded after it (a use from another phone at 10:00 stays, under a count taken at 08:00).
 */

/** How far ahead of the server's clock a phone's may run before its moment is doubted. */
const SKEW_MS = 5 * 60_000;
/** Older than this, a count's moment isn't trusted: it's checked against now, as before. */
const OLDEST_DAYS = 60;

/** The moment a count was taken, from the phone (null: none given, or one that can't be right). */
export function countedAtOf(value: unknown, now = new Date()): Date | null {
  if (typeof value !== "string") return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  if (at.getTime() > now.getTime() + SKEW_MS) return null;
  if (at.getTime() < now.getTime() - OLDEST_DAYS * 86_400_000) return null;
  return at;
}

/** What moved of each item after a moment (by when it was recorded), to take back off stock as it is now. */
export async function movedSince(farmId: string, itemIds: string[], at: Date | null): Promise<Map<string, number>> {
  const moved = new Map<string, number>();
  if (!at || !itemIds.length) return moved;
  await connectDb();
  const later = await StockMovementModel.find(
    { farmId, itemId: { $in: itemIds.map((id) => new Types.ObjectId(id)) }, createdAt: { $gt: at } },
    { itemId: 1, quantity: 1 },
  ).lean();
  for (const m of later) moved.set(String(m.itemId), (moved.get(String(m.itemId)) ?? 0) + m.quantity);
  return moved;
}
