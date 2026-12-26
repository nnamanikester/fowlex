import "server-only";

import { Types } from "mongoose";

import { checkWords, DEFAULT_CHECK_MARGIN, isCheckMargin } from "./count-left";
import { type Category, trackingOf } from "./rules";
import { BROODING_DAYS, daysCovered, ruleOf, shareWeights, splitExactly } from "./share-rules";
import { batchesOver, lastCounted } from "./sharing";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { ageOn } from "@/lib/batches/rules";
import { connectDb, withTransaction } from "@/lib/db";
import { notify } from "@/lib/notify/send";
import { worksOn } from "@/lib/users/on-farm";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";
import { StoreCheckModel } from "@/models/store-check";
import { UserModel } from "@/models/user";

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export type StoreCheckView = {
  id: string;
  version: number;
  kind: "feed" | "charcoal";
  itemId: string;
  name: string;
  unit: string;
  date: string;
  from: string;
  used: number;
  expected: number;
  extra: number;
  marginPct: number;
  status: "open" | "shared" | "lost";
  note: string;
  /** "About 4 bags more feed went than the birds could eat this week. Check the store." */
  text: string;
};

type Doc = {
  _id: unknown;
  __v?: number;
  kind: "feed" | "charcoal";
  itemId: unknown;
  date: string;
  from: string;
  used: number;
  expected: number;
  extra: number;
  marginPct: number;
  status: StoreCheckView["status"];
  note?: string;
};
const view = (c: Doc, item: { name: string; unit: string } | undefined): StoreCheckView => {
  const unit = item?.unit ?? "bag";
  return {
    id: String(c._id),
    version: c.__v ?? 0,
    kind: c.kind,
    itemId: String(c.itemId),
    name: item?.name ?? "An item no longer in stock",
    unit,
    date: c.date,
    from: c.from,
    used: c.used,
    expected: c.expected,
    extra: c.extra,
    marginPct: c.marginPct,
    status: c.status,
    note: c.note ?? "",
    text: checkWords({ kind: c.kind, extra: c.extra, unit, from: c.from, date: c.date }),
  };
};

/**
 * After a count's use is shared (Phase 14.5): sharing must never hide feed that walked away. When
 * more feed went than the birds could eat (over their intake by more than the farm's margin,
 * 30% unless an owner chose another), or charcoal went with no chicks brooding, it's raised on
 * Today and the owners are told on their phones. The shares stand until an owner decides.
 */
export async function raiseStoreCheck(
  actor: Pick<CurrentUser, "farmId" | "businessId">,
  { countId, itemId, day, used }: { countId: string; itemId: string; day: string; used: number },
) {
  const item = await InventoryItemModel.findOne(
    { _id: itemId, farmId: actor.farmId },
    { category: 1, name: 1, unit: 1, unitKg: 1, logDaily: 1 },
  ).lean();
  if (!item || trackingOf({ category: item.category as Category, logDaily: item.logDaily }) !== "count") return null;
  const rule = ruleOf({ category: item.category as Category, name: item.name });
  if (rule === "bird-days") return null;
  const since = await lastCounted(actor.farmId, item._id, new Types.ObjectId(countId), day);
  const days = daysCovered(since, day);
  const batches = await batchesOver(actor.farmId, days);
  if (!batches.length) return null;
  const farm = await FarmModel.findOne({ _id: actor.farmId }, { checkMargin: 1, name: 1 }).lean();
  const marginPct = farm?.checkMargin ?? DEFAULT_CHECK_MARGIN;
  let expected: number;
  if (rule === "intake") {
    const kg = item.unit === "kg" ? 1 : (item.unitKg ?? 0);
    if (!kg) return null;
    const grams = [...shareWeights("intake", batches, days).values()].reduce((n, g) => n + g, 0);
    expected = round3(grams / 1000 / kg);
    if (used <= expected * (1 + marginPct / 100)) return null;
  } else {
    // Charcoal warms chicks in their first three weeks: with none brooding, none should go.
    const brooding = batches.some((b) =>
      days.some((d) => d >= b.placedOn && ageOn(b, d) < BROODING_DAYS && b.alive(d) > 0),
    );
    if (brooding) return null;
    expected = 0;
  }
  const extra = round3(used - expected);
  if (extra <= 0) return null;
  let check;
  try {
    [check] = await StoreCheckModel.create([
      {
        farmId: actor.farmId,
        countId: new Types.ObjectId(countId),
        itemId: item._id,
        kind: rule === "intake" ? "feed" : "charcoal",
        date: day,
        from: days[0],
        used: round3(used),
        expected,
        extra,
        marginPct,
      },
    ]);
  } catch (error) {
    // Raised already for this count and item.
    if ((error as { code?: number }).code === 11000) return null;
    throw error;
  }
  const shown = view(check.toObject() as unknown as Doc, { name: item.name, unit: item.unit });
  const owners = await UserModel.find(
    {
      businessId: actor.businessId,
      role: "owner",
      status: "active",
      accountId: { $exists: true },
      ...worksOn(actor.farmId),
    },
    { accountId: 1 },
  ).lean();
  for (const owner of owners)
    await notify(String(owner.accountId), {
      kind: "log",
      title: `Check the store at ${farm?.name ?? "the farm"}`,
      body: shown.text.replace(/ Check the store\.$/, ""),
      url: "/inventory?view=stock",
      tag: `store-check-${check._id}`,
    });
  return shown;
}

/** The farm's store checks waiting for an owner, newest first. */
export async function openStoreChecks(farmId: string): Promise<StoreCheckView[]> {
  await connectDb();
  const docs = await StoreCheckModel.find({ farmId, status: "open" }).sort({ date: -1, _id: -1 }).lean();
  if (!docs.length) return [];
  const items = new Map(
    (
      await InventoryItemModel.find({ farmId, _id: { $in: docs.map((d) => d.itemId) } }, { name: 1, unit: 1 })
        .setOptions({ withDeleted: true })
        .lean()
    ).map((i) => [String(i._id), { name: i.name, unit: i.unit }]),
  );
  return docs.map((d) => view(d as unknown as Doc, items.get(String(d.itemId))));
}

/**
 * An owner's answer to a store check: share it to the batches anyway (the shares stand), or record
 * the extra as lost (a loss, not feed, with a note): the batches keep only what their birds could
 * eat, and the rest leaves the store as the count's own `adjustment`, marked lost.
 */
export async function decideStoreCheck(
  actor: CurrentUser,
  id: string,
  input: { decision?: unknown; note?: unknown; version?: unknown },
) {
  if (actor.role !== "owner") throw new HttpError(403, "forbidden", "Only an owner can decide a store check.");
  await connectDb();
  const check = Types.ObjectId.isValid(id) ? await StoreCheckModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!check) throw new HttpError(404, "not_found", "That store check doesn't exist any more.");
  if (check.status !== "open") throw new HttpError(409, "decided", "This store check was already decided.");
  if (typeof input.version !== "number" || input.version !== check.__v)
    throw new HttpError(409, "stale", "Someone decided this store check just now. Open it again.");
  const decision = input.decision;
  if (decision !== "share" && decision !== "lost")
    throw new HttpError(400, "invalid_check", "Choose to share it to the batches, or record it as lost.", "decision");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  if (decision === "lost" && !note)
    throw new HttpError(400, "invalid_check", "Say what happened, in a few words.", "note");
  await withTransaction(async (session) => {
    if (decision === "lost") {
      const shares = await StockMovementModel.find({
        farmId: actor.farmId,
        itemId: check.itemId,
        "source.kind": "count",
        "source.id": check.countId,
        type: "usage",
        batchId: { $ne: null },
      }).session(session);
      const total = round3(shares.reduce((n, m) => n - m.quantity, 0));
      const lost = Math.min(check.extra, total);
      // What the birds could eat stays with the batches, shared as before; the rest is lost.
      const keep = splitExactly(round3(total - lost), new Map(shares.map((m) => [String(m._id), -m.quantity])));
      for (const m of shares) {
        m.$session(session);
        const q = keep.get(String(m._id)) ?? 0;
        if (q > 0) {
          m.set({ quantity: -q });
          await m.save();
        } else await m.softDelete();
      }
      if (lost > 0)
        await StockMovementModel.create(
          [
            {
              farmId: actor.farmId,
              createdBy: actor.id,
              itemId: check.itemId,
              type: "adjustment",
              date: check.date,
              quantity: -lost,
              unitCostKobo: null,
              source: { kind: "count", id: check.countId },
              notes: `Lost: ${note}`,
            },
          ],
          { session },
        );
    }
    check.$session(session);
    check.set({
      status: decision === "lost" ? "lost" : "shared",
      note,
      decidedByName: actor.name,
      decidedAt: new Date(),
    });
    await check.save();
  });
  return (await openStoreChecks(actor.farmId)).length;
}

/** How far over the birds' intake a count's feed may go before the check, percent: owners choose. */
export async function setCheckMargin(actor: CurrentUser, margin: unknown) {
  if (actor.role !== "owner") throw new HttpError(403, "forbidden", "Only an owner can change the store check.");
  if (!isCheckMargin(margin)) throw new HttpError(400, "invalid_check", "Choose 5% to 200%.", "margin");
  await connectDb();
  await FarmModel.updateOne({ _id: actor.farmId }, { $set: { checkMargin: margin } });
  return { checkMargin: margin };
}

/** The farm's store check margin, percent. */
export async function checkMarginOf(farmId: string) {
  await connectDb();
  return (await FarmModel.findOne({ _id: farmId }, { checkMargin: 1 }).lean())?.checkMargin ?? DEFAULT_CHECK_MARGIN;
}
