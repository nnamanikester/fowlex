import "server-only";

import { type ClientSession, Types } from "mongoose";

import { nameKey, quantity as formatQuantity, unitsOf } from "./rules";
import { ledger } from "./stock";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { FarmModel } from "@/models/farm";
import { type InventoryItem, InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";

export type Transfer = {
  /** Shared by the movement out and the movement in. */
  id: string;
  outId: string;
  inId: string;
  /** The item it went into on the other farm (made there if it wasn't). */
  toItemId: string;
  toFarm: { id: string; name: string };
  quantity: number;
  /** What one unit was worth when it left: the source item's average cost that day. */
  unitCostKobo: number;
  valueKobo: number;
};

const bad = (field: string, message: string) => new HttpError(400, "invalid_transfer", message, field);

/**
 * Moves stock from the farm in view to another farm of the business: out of the item at its
 * average cost on the day, and into the other farm's item of the same name (made there, like this
 * one, if it has none) at that same cost. Total stock and its value don't change, so it's never
 * spending, usage or a batch's cost. Both movements carry one transfer id: deleting either undoes both.
 */
export async function moveStock(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
): Promise<Transfer> {
  await connectDb();
  if (!can(actor.role, "inventory.write")) throw new HttpError(403, "forbidden", "Your role can't do this.");
  // Sent again (tapped twice, or a retry): the move it made the first time.
  const rid = typeof input.requestId === "string" && /^[\w-]{8,64}$/.test(input.requestId) ? input.requestId : null;
  const earlier = rid
    ? await StockMovementModel.findOne({ farmId: actor.farmId, clientRequestId: rid, type: "transfer" }).lean()
    : null;
  if (earlier?.transfer?.id) return transferOf(String(earlier.transfer.id));

  const item =
    typeof input.itemId === "string" && Types.ObjectId.isValid(input.itemId)
      ? await InventoryItemModel.findOne({ _id: input.itemId, farmId: actor.farmId }).lean()
      : null;
  if (!item) throw bad("itemId", "Choose an item on this farm.");
  const to =
    typeof input.toFarmId === "string" && Types.ObjectId.isValid(input.toFarmId)
      ? await FarmModel.findOne({ _id: input.toFarmId, businessId: actor.businessId, status: { $ne: "closed" } }).lean()
      : null;
  if (!to) throw bad("toFarmId", "Choose one of your other farms.");
  if (String(to._id) === actor.farmId) throw bad("toFarmId", "It's already on this farm. Choose another farm.");

  const amount = input.quantity;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000)
    throw bad("quantity", "Enter how many to move.");
  const moved = Math.round(amount * 1000) / 1000;
  const date = input.date === undefined || input.date === "" ? today : input.date;
  if (typeof date !== "string" || !isISODate(date)) throw bad("date", "Choose the day.");
  if (date > today) throw bad("date", "That's in the future.");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 500) : "";

  return withTransaction(async (session) => {
    // What's in store that day, and never less later on: stock can't leave before it's there.
    const moves = await StockMovementModel.find({ farmId: actor.farmId, itemId: item._id }).session(session).lean();
    const rows = ledger(
      moves.map((m) => ({
        id: String(m._id),
        type: m.type,
        date: m.date,
        quantity: m.quantity,
        unitCostKobo: m.unitCostKobo ?? null,
        costKobo: m.costKobo ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
    ).rows;
    const upTo = rows.filter((r) => r.date <= date);
    const then = upTo.at(-1);
    const available = Math.min(then?.balance ?? 0, ...rows.filter((r) => r.date > date).map((r) => r.balance));
    if (moved > available)
      throw bad(
        "quantity",
        available > 0
          ? `Only ${formatQuantity(available, item.unit)} in store to move.`
          : `There's no ${item.name} in store to move.`,
      );
    // The average cost that day, unrounded: the units leave at it and arrive at it, to the kobo.
    const unitCostKobo = then!.balanceValueKobo / then!.balance;

    const toItemId = await itemOnFarm(session, actor, { id: String(to._id), name: to.name }, item);
    const id = new Types.ObjectId();
    const common = { createdBy: actor.id, type: "transfer" as const, date, unitCostKobo, notes };
    const [out] = await StockMovementModel.create(
      [
        {
          ...common,
          farmId: actor.farmId,
          itemId: item._id,
          quantity: -moved,
          transfer: { id, farmId: to._id },
          clientRequestId: rid,
        },
      ],
      { session },
    );
    const [into] = await StockMovementModel.create(
      [
        {
          ...common,
          farmId: to._id,
          itemId: toItemId,
          quantity: moved,
          transfer: { id, farmId: new Types.ObjectId(actor.farmId) },
        },
      ],
      { session },
    );
    return {
      id: String(id),
      outId: String(out._id),
      inId: String(into._id),
      toItemId: String(toItemId),
      toFarm: { id: String(to._id), name: to.name },
      quantity: moved,
      unitCostKobo,
      valueKobo: Math.round(moved * unitCostKobo),
    };
  });
}

/**
 * The other farm's item of the same name, made there the way this one is if it has none. One counted
 * in another unit (or another bag size) is refused: 10 bags can't go into an item kept in kg.
 */
async function itemOnFarm(
  session: ClientSession,
  actor: CurrentUser,
  farm: { id: string; name: string },
  item: Pick<InventoryItem, "name" | "nameKey" | "category" | "unit" | "unitKg" | "withdrawalDays">,
) {
  const found = await InventoryItemModel.findOne({ farmId: farm.id, nameKey: item.nameKey }).session(session);
  if (found) {
    if (found.unit !== item.unit || (found.unitKg ?? null) !== (item.unitKg ?? null))
      throw bad(
        "itemId",
        `${farm.name} counts ${found.name} in ${found.unitKg ? `${found.unitKg} kg ` : ""}${unitsOf(found.unit)}. Make the two items match first.`,
      );
    // Stock arriving puts an archived item back in use.
    if (found.archived) {
      found.archived = false;
      await found.save();
    }
    return found._id;
  }
  const [made] = await InventoryItemModel.create(
    [
      {
        farmId: farm.id,
        createdBy: actor.id,
        name: item.name,
        nameKey: nameKey(item.name),
        category: item.category,
        unit: item.unit,
        unitKg: item.unitKg ?? null,
        withdrawalDays: item.withdrawalDays ?? null,
      },
    ],
    { session },
  );
  return made._id;
}

/** A transfer already made, as `moveStock` answered it. */
async function transferOf(id: string): Promise<Transfer> {
  const [out, into] = await Promise.all([
    StockMovementModel.findOne({ "transfer.id": id, quantity: { $lt: 0 } }).lean(),
    StockMovementModel.findOne({ "transfer.id": id, quantity: { $gt: 0 } }).lean(),
  ]);
  const farm = await FarmModel.findOne({ _id: into!.farmId }, { name: 1 }).lean();
  const unitCostKobo = into!.unitCostKobo ?? 0;
  return {
    id,
    outId: String(out!._id),
    inId: String(into!._id),
    toItemId: String(into!.itemId),
    toFarm: { id: String(into!.farmId), name: farm?.name ?? "" },
    quantity: into!.quantity,
    unitCostKobo,
    valueKobo: Math.round(into!.quantity * unitCostKobo),
  };
}

/** Undoes a transfer: the movement out of one farm and into the other go together. */
export async function undoTransfer(id: Types.ObjectId) {
  await withTransaction(async (session) => {
    const both = await StockMovementModel.find({ "transfer.id": id }).session(session);
    for (const m of both) await m.softDelete();
  });
}
