import "server-only";

import { placedCount } from "../rules";
import { liveBirds } from "../bird-count";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { requireLimit } from "@/lib/plans/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { logTotals, NO_TOTALS } from "@/lib/logs/service";
import { DailyLogModel } from "@/models/daily-log";
import { HealthEventModel } from "@/models/health-event";

import { load, stale } from "./changing";
import { n } from "./making";
import { getBatch } from "./views";

export type CloseTally = { placed: number; deaths: number; culls: number; sold: number; unaccounted: number };

/**
 * Closes a batch once every bird placed is accounted for as dead, culled or sold. Refused with the
 * number still unaccounted for (in `details.tally`) otherwise. The close date can't be before the
 * batch's last record or in the future; from then its logs and health record are locked, and its
 * house's rest starts.
 */
export async function closeBatch(
  actor: CurrentUser,
  id: string,
  input: { closedOn?: unknown; version?: unknown },
  today = lagosToday(),
) {
  const batch = await load(actor, id);
  if (batch.status === "closed") throw new HttpError(409, "closed", `${batch.code} is already closed.`);
  if (typeof input.version !== "number" || input.version !== batch.__v) throw stale();
  if (batch.placedOn > today) throw new HttpError(409, "not_placed", "These chicks haven't been placed yet.");

  const totals = (await logTotals(actor.farmId, [id])).get(id) ?? NO_TOTALS;
  const tally: CloseTally = {
    placed: placedCount(batch),
    deaths: totals.deaths,
    culls: totals.culls,
    sold: totals.sold,
    unaccounted: liveBirds({ placed: placedCount(batch), ...totals }),
  };
  if (tally.unaccounted)
    throw new HttpError(
      409,
      "birds_unaccounted",
      `${n(tally.unaccounted)} bird${tally.unaccounted === 1 ? " isn't" : "s aren't"} accounted for. Log ${
        tally.unaccounted === 1 ? "it" : "them"
      } as dead, culled or sold before closing.`,
      undefined,
      { tally },
    );

  const closedOn = input.closedOn === undefined || input.closedOn === "" ? today : input.closedOn;
  const [lastLog, lastHealth] = await Promise.all([
    DailyLogModel.findOne({ farmId: actor.farmId, batchId: id }, { date: 1, endDate: 1 }).sort({ date: -1 }).lean(),
    HealthEventModel.findOne({ farmId: actor.farmId, batchId: id }, { date: 1 }).sort({ date: -1 }).lean(),
  ]);
  const last = [batch.placedOn, lastLog?.endDate ?? lastLog?.date, lastHealth?.date].filter(Boolean).sort().at(-1)!;
  if (typeof closedOn !== "string" || !isISODate(closedOn))
    throw new HttpError(400, "invalid_close", "Choose the day the house was emptied.", "closedOn");
  if (closedOn > today) throw new HttpError(400, "invalid_close", "That's in the future.", "closedOn");
  if (closedOn < last)
    throw new HttpError(
      400,
      "invalid_close",
      `The batch has records up to ${last}; close it on or after that.`,
      "closedOn",
    );

  batch.set({ status: "closed", closedOn });
  try {
    await batch.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return (await getBatch(actor.farmId, id, today))!;
}

/** Undoes a close made by mistake: the batch goes back to selling, and its records unlock. */
export async function reopenBatch(actor: CurrentUser, id: string, today = lagosToday()) {
  const batch = await load(actor, id);
  if (batch.status !== "closed") throw new HttpError(409, "not_closed", `${batch.code} isn't closed.`);
  await requireLimit("active_batches", actor.businessId);
  batch.set({ status: "selling", closedOn: null });
  await batch.save();
  return (await getBatch(actor.farmId, id, today))!;
}
