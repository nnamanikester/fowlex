import "server-only";

import { BAG_KG, bagsUsed, kgFromBags, SUPPLY_CATEGORIES, type LogInput } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { vaccineFor } from "@/lib/health/rules";
import { stockItem } from "@/lib/inventory/movements";
import { type Category, USE_OF } from "@/lib/inventory/rules";
import { InventoryItemModel } from "@/models/inventory-item";

/**
 * Checks the chosen feed is a feed item on the farm and names the log's feed after it, and works
 * out the kg from bags when feed was counted that way.
 */
export async function withFeed(actor: CurrentUser, log: LogInput, before: string[] = []) {
  const farmId = actor.farmId;
  // Everything else used must be on the farm's stock list, and not feed (that has its own field).
  // Drugs and vaccines go on the batch's health record; one already on a log from before stays, so
  // the log can still be changed.
  if (log.supplies.length) {
    const ids = log.supplies.map((s) => s.itemId);
    const items = await InventoryItemModel.find({ farmId, _id: { $in: ids } }, { _id: 1, category: 1 }).lean();
    const given = items.find((i) => USE_OF[i.category as Category] === "batch" && !before.includes(String(i._id)));
    if (given)
      throw new HttpError(
        400,
        "invalid_log",
        "Drugs and vaccines go on the batch's health record, so the dose and the days before sale are kept.",
        "supplies",
      );
    const usable = items.filter(
      (i) => (SUPPLY_CATEGORIES as readonly string[]).includes(i.category) || before.includes(String(i._id)),
    );
    if (usable.length !== new Set(ids).size)
      throw new HttpError(400, "invalid_log", "Choose things from your stock (feed goes in its own box).", "supplies");
  }
  const item = log.feedItemId
    ? await InventoryItemModel.findOne({ _id: log.feedItemId, farmId, category: "feed" }).lean()
    : null;
  if (log.feedItemId && !item) throw new HttpError(400, "invalid_log", "Choose a feed from your stock.", "feedItemId");
  if (item) log.feedType = item.name.slice(0, 40);
  // Counted by bags: the kg those bags held (the item's bag size, else 25 kg).
  if (log.feedSource === "bags") {
    const used = bagsUsed({ before: log.bagLeftBefore!, opened: log.feedBags!, after: log.bagLeft! });
    log.feedKg = kgFromBags(used, item?.unit === "bag" && item.unitKg ? item.unitKg : BAG_KG);
  }
  // Feed eaten that isn't in the store: it comes off a feed item made for it, which then asks for
  // its purchase, so the feed is counted and its cost isn't lost.
  if (!item && log.feedKg > 0) {
    const made = await stockItem(null, actor, {
      name: !log.feedType ? "Feed" : /feed/i.test(log.feedType) ? log.feedType : `${log.feedType} feed`,
      category: "feed",
      unit: "bag",
      unitKg: BAG_KG,
      // Made by a log: the farm logs this feed every day, until it chooses to count it instead.
      logDaily: true,
    });
    log.feedItemId = String(made._id);
    log.feedType = made.name.slice(0, 40);
  }
}

/** The farm's vaccine item for a scheduled dose, if it has one. */
export async function vaccineItem(farmId: string, dose: { vaccine: string; disease: string }) {
  const items = await InventoryItemModel.find({ farmId, category: "vaccine", archived: { $ne: true } })
    .sort({ _id: 1 })
    .lean();
  return vaccineFor(items, dose);
}
