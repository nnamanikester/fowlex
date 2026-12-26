import "server-only";

import { paidCount, placedCount } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db";
import { syncChicks } from "@/lib/expenses/chicks";

import { load, stale } from "./changing";
import { clean, needsConfirmation, placementWarnings } from "./making";
import { type Doc, getBatch, view } from "./views";

/**
 * Booked chicks picked up and placed: what turned up (delivered, dead on arrival, free extras), the
 * house they went into and the day. The batch starts that day; what was paid stays as booked, and
 * any chicks the hatchery didn't hand over are counted as its shortfall.
 */
export async function pickUpBatch(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  { confirm = false, version }: { confirm?: boolean; version: unknown },
  today = lagosToday(),
) {
  const batch = await load(actor, id);
  if (batch.status === "closed") throw new HttpError(409, "closed", "A closed batch can't be changed.");
  if (batch.pickedUp !== false && batch.placedOn <= today)
    throw new HttpError(409, "placed", `${batch.code}'s chicks are already in the house.`);
  if (typeof version !== "number" || version !== batch.__v) throw stale();
  const current = view(batch.toObject() as unknown as Doc, "", today);
  const on = input.pickedUpOn === undefined || input.pickedUpOn === "" ? today : input.pickedUpOn;
  if (typeof on !== "string" || !isISODate(on) || on > today)
    throw new HttpError(400, "invalid_batch", "Choose the day they were picked up: today or earlier.", "pickedUpOn");
  const values = clean(
    {
      ...current,
      placedOn: on,
      houseId: input.houseId ?? current.houseId,
      delivered: input.delivered ?? current.delivered,
      deadOnArrival: input.deadOnArrival ?? 0,
      freeExtras: input.freeExtras ?? 0,
    },
    today,
  );
  // Checked when booked: ask again only if they went into another house, or more came.
  if (values.houseId !== current.houseId || placedCount(values) > placedCount(current)) {
    const warnings = await placementWarnings(actor.farmId, values, today, id);
    if (warnings.length && !confirm) throw needsConfirmation(warnings);
  }
  batch.set({ ...values, pickedUp: true, bookedChicks: batch.bookedChicks ?? paidCount(current) });
  try {
    await withTransaction(async (session) => {
      batch.$session(session);
      await batch.save();
      await syncChicks(session, batch, today);
    });
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return (await getBatch(actor.farmId, id, today))!;
}
