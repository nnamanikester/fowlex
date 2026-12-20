import { AsyncLocalStorage } from "node:async_hooks";

import type { Types } from "mongoose";

import { asPlatform, inBusiness } from "./context";
import { businessReadOnly } from "@/lib/billing/subscriptions";
import { today } from "@/lib/dates";
import { allows, workOutEntitlements } from "@/lib/plans/entitlements";
import type { FeatureKey } from "@/lib/plans/features";
import { BusinessModel } from "@/models/business";
import { JobCursorModel } from "@/models/job-cursor";

/** Businesses read at a time: a job never holds every business in memory. */
export const CHUNK = 50;

/** A business a job failed for, and why. */
export type JobFailure = { businessId: string; error: string };

/**
 * A scheduled job's run, while it runs (src/lib/operations/jobs.ts runJob): its name, when it must
 * stop to stay within the platform's time limit, the businesses it failed for, and whether it
 * stopped short (`more`: it carries on from its cursor in a follow-up, or its next run that day).
 */
export type JobRunState = {
  job: string;
  deadline: number;
  day: string;
  failures: JobFailure[];
  more: boolean;
  businesses: number;
  passes: number;
};
const running = new AsyncLocalStorage<JobRunState>();

/**
 * Notes that a job failed for one business without stopping (a job that walks its own list, like
 * billing): logged, and in the run's JobRun when it's a scheduled run.
 */
export function noteJobFailure(businessId: string, error: unknown, what = "job") {
  const run = running.getStore();
  run?.failures.push({ businessId, error: (error as Error)?.message ?? String(error) });
  console.error(`[jobs] ${what} failed for business ${businessId}`, error);
}

/** Runs `fn` as job `job`'s run, with `budgetMs` to work in. Says what happened alongside the result. */
export async function asJobRun<T>(job: string, budgetMs: number, fn: () => Promise<T>, now = new Date()) {
  const state: JobRunState = {
    job,
    deadline: now.getTime() + budgetMs,
    day: today(now),
    failures: [],
    more: false,
    businesses: 0,
    passes: 0,
  };
  const result = await running.run(state, fn);
  return { result, state };
}

/**
 * Runs a scheduled job once for each active business, inside that business: every query the job
 * makes is held to it, so a job can never mix two businesses' records, and a scan "across all
 * farms" is one business's farms at a time. Returns the sum of what each turn counted.
 *
 * It grows with Fowlex: businesses are read in chunks of CHUNK, oldest first; one business's
 * failure is caught and noted (in its JobRun) and the rest carry on; and within a job's run
 * (asJobRun) it stops before the run's time is up, keeping a cursor (JobCursor) to carry on from in
 * the run's follow-up, or the next run the same day. Every job is safe to run twice: what it sends
 * or makes it marks, so nothing goes out twice.
 *
 * A job for one feature (`needs`) skips businesses whose plan doesn't include it: their records
 * stay as they are, and the job picks them up again if the feature comes back.
 *
 * A job that makes records (`writes`: recurring expenses, forecast snapshots) skips a business that
 * only reads (its subscription unpaid, src/lib/billing/status.ts isReadOnly), as a person there
 * would be refused; reminders and reads still run. It picks the business up again once it's paid.
 */
export async function everyBusiness(
  job: () => Promise<number>,
  { needs, writes = false }: { needs?: FeatureKey; writes?: boolean } = {},
) {
  const run = running.getStore();
  const pass = run ? run.passes++ : 0;
  const cursorKey = run ? `${run.job}:${pass}:${run.day}` : null;
  let after: Types.ObjectId | null = null;
  if (cursorKey) after = (await JobCursorModel.findById(cursorKey).lean())?.after ?? null;
  const keep = async (done: boolean) => {
    if (!cursorKey) return;
    if (done) await JobCursorModel.deleteOne({ _id: cursorKey });
    else await JobCursorModel.updateOne({ _id: cursorKey }, { after, updatedAt: new Date() }, { upsert: true });
  };

  let total = 0;
  for (;;) {
    const page: { _id: Types.ObjectId }[] = await asPlatform(() =>
      BusinessModel.find({ status: "active", ...(after && { _id: { $gt: after } }) }, { _id: 1 })
        .sort({ _id: 1 })
        .limit(CHUNK)
        .lean(),
    );
    if (!page.length) break;
    for (const { _id } of page) {
      if (run && Date.now() >= run.deadline) {
        run.more = true;
        await keep(false);
        return total;
      }
      try {
        if (needs && !allows(await workOutEntitlements(_id), needs)) continue;
        if (writes && (await businessReadOnly(_id))) continue;
        total += await inBusiness(_id, job);
        if (run) run.businesses++;
      } catch (error) {
        const failure = { businessId: String(_id), error: (error as Error)?.message ?? String(error) };
        if (run) run.failures.push(failure);
        console.error(`[jobs] ${run?.job ?? "job"} failed for business ${failure.businessId}`, error);
      } finally {
        after = _id;
      }
    }
    await keep(false);
  }
  await keep(true);
  return total;
}
