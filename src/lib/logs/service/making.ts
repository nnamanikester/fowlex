import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { placedCount } from "@/lib/batches/rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { syncLogFeed } from "@/lib/inventory/movements";
import { DailyLogModel } from "@/models/daily-log";

import { recordVaccines } from "./changing";
import { alreadyLogged, check, clean, openBatch, overlapping } from "./checks";
import { withFeed } from "./feed";
import { logTotals } from "./totals";
import { type Doc, type LogView, view } from "./views";

/**
 * Records a batch's day. One log per batch per day: a second is refused with the existing log's id
 * so the phone can open it. `requestId` makes a resent log (from a phone that was offline) return
 * the one already saved instead of failing.
 */
export async function createLog(
  actor: CurrentUser,
  input: Record<string, unknown>,
  { requestId }: { requestId?: string } = {},
  today = lagosToday(),
): Promise<{ log: LogView; created: boolean }> {
  await connectDb();
  const id = typeof requestId === "string" && /^[\w-]{8,64}$/.test(requestId) ? requestId : null;
  if (id) {
    const sent = await DailyLogModel.findOne({ farmId: actor.farmId, clientRequestId: id }).lean();
    if (sent) return { log: view(sent as unknown as Doc), created: false };
  }
  const values = clean(input);
  const batch = await openBatch(actor.farmId, values.batchId);
  const totals = (await logTotals(actor.farmId, [String(batch._id)])).get(String(batch._id));
  const removed = totals ? totals.deaths + totals.culls + totals.sold : 0;
  const log = check(values, {
    today,
    placedOn: batch.placedOn,
    aliveBefore: placedCount(batch) - removed,
    layer: batch.type === "layer",
    breeder: !!batch.breeder,
    cocksBefore: (batch.cocks ?? 0) - (totals?.cockDeaths ?? 0),
  });

  const existing = await overlapping(actor.farmId, batch._id, log.date, log.endDate);
  if (existing) {
    // The same log, sent again while the first copy was being saved.
    if (id && existing.clientRequestId === id) return { log: view(existing as unknown as Doc), created: false };
    throw alreadyLogged(log, String(existing._id));
  }
  await withFeed(actor, log);
  try {
    const saved = await withTransaction(async (session) => {
      const [doc] = await DailyLogModel.create(
        [{ ...log, farmId: actor.farmId, createdBy: actor.id, clientRequestId: id }],
        { session },
      );
      await syncLogFeed(session, actor, { ...log, id: String(doc._id) });
      return doc;
    });
    await recordVaccines(actor, batch, log, input.vaccines, today);
    return { log: view(saved.toObject() as unknown as Doc), created: true };
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // Sent twice at once, or another phone logged the same day a moment earlier.
    const sent = id ? await DailyLogModel.findOne({ farmId: actor.farmId, clientRequestId: id }).lean() : null;
    if (sent) return { log: view(sent as unknown as Doc), created: false };
    const other = await overlapping(actor.farmId, batch._id, log.date, log.endDate);
    throw alreadyLogged(log, String(other?._id ?? ""));
  }
}
