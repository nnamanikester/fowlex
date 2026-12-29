import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type FarmDayMedicine } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { needsAttention, vaccinationPlan, vaccineFor } from "@/lib/health/rules";
import { dropHealthLinks, syncHealthLinks } from "@/lib/health/links";
import { HealthEventModel } from "@/models/health-event";
import { InventoryItemModel } from "@/models/inventory-item";

type Batch = {
  _id: Types.ObjectId;
  code: string;
  breed: string;
  placedOn: string;
  ageAtPlacementDays?: number | null;
  status: string;
};

/** One health record the day will write: a batch that got a medicine, and the dose it counts as. */
export type Given = {
  batch: Batch;
  item: { _id: Types.ObjectId; name: string; category: string; withdrawalDays?: number | null };
  quantity: number;
  scheduleKey: string | null;
  route: string;
};

const bad = (message: string) => new HttpError(400, "invalid_log", message, "medicine");

/**
 * What was given, checked before anything is saved: each from the store (a drug or a vaccine), to
 * batches with birds that day, a dose each. A vaccine counts as the batch's programme dose it's for
 * when that dose is due (or overdue) and not recorded yet, so the programme shows it given.
 */
export async function medicineGiven(
  farmId: string,
  date: string,
  medicine: FarmDayMedicine[],
  batches: Batch[],
  dayId: Types.ObjectId | null,
): Promise<Given[]> {
  if (!medicine.length) return [];
  const ids = medicine.map((m) => m.itemId).filter((id) => Types.ObjectId.isValid(id));
  const items = await InventoryItemModel.find({
    farmId,
    _id: { $in: ids },
    category: { $in: ["medication", "vaccine"] },
  }).lean();
  // Doses already on each batch's record (not this day's own, which it's about to write again).
  const recorded = await HealthEventModel.find(
    {
      farmId,
      batchId: { $in: batches.map((b) => b._id) },
      scheduleKey: { $type: "string" },
      farmDayId: { $ne: dayId },
    },
    { batchId: 1, scheduleKey: 1, date: 1 },
  ).lean();
  const given: Given[] = [];
  for (const m of medicine) {
    const item = items.find((i) => String(i._id) === m.itemId);
    if (!item) throw bad("Choose each medicine or vaccine from your store.");
    if (typeof m.quantity !== "number" || !Number.isFinite(m.quantity) || m.quantity <= 0 || m.quantity > 1_000_000)
      throw bad(`Say how much ${item.name} each batch got.`);
    if (!m.batchIds.length) throw bad(`Tick the batches that got ${item.name}.`);
    for (const batchId of m.batchIds) {
      const batch = batches.find((b) => String(b._id) === batchId);
      if (!batch) throw bad(`A batch that got ${item.name} has no birds that day.`);
      const done = new Map(
        recorded.filter((r) => String(r.batchId) === batchId).map((r) => [r.scheduleKey!, r.date] as [string, string]),
      );
      const dose =
        item.category === "vaccine"
          ? (needsAttention(
              vaccinationPlan({ ...batch, ageAtPlacementDays: batch.ageAtPlacementDays ?? 0 }, done, date),
            ).find((d) => vaccineFor([item], d)) ?? null)
          : null;
      // The same dose twice on one day (two vaccines for it): only the first counts as it.
      const taken = given.some((g) => g.batch === batch && g.scheduleKey && g.scheduleKey === dose?.key);
      given.push({
        batch,
        item,
        quantity: m.quantity,
        scheduleKey: dose && !taken ? dose.key : null,
        route: dose?.route ?? "",
      });
    }
  }
  return given;
}

/**
 * Writes what was given into each batch's health record, inside the day's transaction: the dose,
 * the withdrawal days the drug's item keeps, and the stock it used (once). The day saved again
 * takes back what it wrote before and writes it afresh.
 */
export async function saveGiven(
  session: ClientSession,
  actor: CurrentUser,
  dayId: Types.ObjectId,
  date: string,
  given: Given[],
) {
  const before = await HealthEventModel.find({ farmId: actor.farmId, farmDayId: dayId }).session(session);
  for (const event of before) {
    await dropHealthLinks(session, event._id);
    event.$session(session);
    await event.softDelete();
  }
  for (const g of given) {
    const [event] = await HealthEventModel.create(
      [
        {
          farmId: actor.farmId,
          createdBy: actor.id,
          farmDayId: dayId,
          batchId: g.batch._id,
          date,
          kind: g.item.category === "vaccine" ? "vaccination" : "medication",
          product: g.item.name,
          scheduleKey: g.scheduleKey,
          route: g.route,
          givenBy: actor.name,
          costKobo: 0,
          itemId: g.item._id,
          quantity: g.quantity,
          withdrawalDays: g.item.withdrawalDays ?? 0,
          notes: "From the farm's day",
        },
      ],
      { session },
    );
    await syncHealthLinks(session, actor, event);
  }
}

/** A programme dose due (or overdue) for a batch on the day, not given yet: the log ticks it to start. */
export type DueDose = { batchId: string; key: string; vaccine: string; disease: string };

/** The doses due on `date` for these batches, so the log can tick the batches due a vaccine. */
export async function dosesDue(
  farmId: string,
  batches: { id: string; breed: string; placedOn: string; ageAtPlacementDays?: number | null; status: string }[],
  date: string,
): Promise<DueDose[]> {
  if (!batches.length) return [];
  const recorded = await HealthEventModel.find(
    { farmId, batchId: { $in: batches.map((b) => new Types.ObjectId(b.id)) }, scheduleKey: { $type: "string" } },
    { batchId: 1, scheduleKey: 1, date: 1 },
  ).lean();
  return batches.flatMap((b) => {
    const done = new Map(
      recorded.filter((r) => String(r.batchId) === b.id).map((r) => [r.scheduleKey!, r.date] as [string, string]),
    );
    return needsAttention(vaccinationPlan({ ...b, ageAtPlacementDays: b.ageAtPlacementDays ?? 0 }, done, date)).map(
      (d) => ({ batchId: b.id, key: d.key, vaccine: d.vaccine, disease: d.disease }),
    );
  });
}
