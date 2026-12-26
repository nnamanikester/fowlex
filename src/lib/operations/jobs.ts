import "server-only";

import { waitUntil } from "@vercel/functions";
import { NextResponse } from "next/server";

import { runAs, SCHEDULE } from "@/lib/audit/context";
import { runBilling } from "@/lib/billing/renewals";
import { sendEndingWarnings } from "@/lib/contracts/service";
import { fromCron } from "@/lib/cron";
import { today } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { sendMonthlySummaries } from "@/lib/finance/monthly-email";
import { takeAllSnapshots } from "@/lib/forecast/snapshots";
import { sendHatcheryReminders } from "@/lib/hatchery/reminders";
import { sendLowStockAlerts } from "@/lib/inventory/alerts";
import { sendCountReminders } from "@/lib/notify/count-reminders";
import { sendLogReminders } from "@/lib/notify/log-reminders";
import { sendWeeklySummaries } from "@/lib/notify/weekly";
import { runWaitingExports } from "@/lib/exports/service";
import { sendOverdueReminders } from "@/lib/invoices/reminders";
import { sendDueMessageEmails } from "@/lib/messages/service";
import { runRecurring } from "@/lib/recurring/service";
import { settleWallets } from "@/lib/wallets/jobs";
import { reconcileTreasury } from "@/lib/wallets/reconcile";
import { syncTreasury } from "@/lib/wallets/treasury";
import { asJobRun } from "@/lib/tenancy/jobs";
import { JobRunModel } from "@/models/job-run";

/**
 * How long a run may work before it stops and leaves the rest to a follow-up: under Vercel's
 * function limit (60 seconds on Hobby), with room to record the run. JOB_BUDGET_SECONDS changes it.
 */
export const jobBudgetMs = () => Number(process.env.JOB_BUDGET_SECONDS ?? 45) * 1000;
/** At most this many follow-ups a run starts itself in a row; the next day's run starts afresh. */
export const MAX_HOPS = 20;
const FAILURES_KEPT = 50;

/**
 * Every scheduled job (plan step 7.7), once: what it's called, when Vercel runs it (vercel.json, in
 * UTC), and what it does. A run starts from Vercel's schedule (its cron route, cronRoute) or from
 * the console (Run now, operations.run); either way it's recorded as a JobRun: when, how long,
 * whether it went through, what it returned, and why not. Each job is safe to run again: nothing is
 * charged or sent twice.
 */
export const JOBS = {
  treasury: {
    label: "Sync Paystack",
    schedule: "Daily, 05:00 Lagos",
    run: () => syncTreasury(),
  },
  wallets: {
    label: "Settle waiting money",
    schedule: "Every 10 minutes",
    run: () => settleWallets(),
  },
  reconcile: {
    label: "Reconcile Paystack and the platform wallet",
    schedule: "Daily, 05:45 Lagos",
    run: async () => {
      await syncTreasury();
      const r = await reconcileTreasury();
      return r ? { differenceKobo: r.differenceKobo, differences: r.differences.length } : { reconciled: false };
    },
  },
  recurring: {
    label: "Recurring expenses",
    schedule: "Daily, 06:00 Lagos",
    run: async () => ({ made: await runRecurring() }),
  },
  billing: {
    label: "Billing: trials, renewals, retries, reminders",
    schedule: "Daily, 06:30 Lagos",
    run: async (origin: string) => {
      // Money whose webhook never came is settled first, whatever the wallets' own job does.
      await settleWallets().catch((error) => console.error("[wallets] settling before billing", error));
      return runBilling(new Date(), origin);
    },
  },
  "low-stock": {
    label: "Low stock alerts",
    schedule: "Daily, 07:00 Lagos",
    run: async (origin: string) => ({ sent: await sendLowStockAlerts(origin) }),
  },
  contracts: {
    label: "Contracts ending",
    schedule: "Daily, 07:30 Lagos",
    run: async (origin: string) => ({ warned: await sendEndingWarnings(origin) }),
  },
  reminders: {
    label: "Overdue invoice reminders, waiting exports, and Fowlex's scheduled messages by email",
    schedule: "Daily, 09:00 Lagos",
    // Also builds any "Export everything" whose background run never finished, and emails any
    // message scheduled to start since, to those who asked.
    run: async (origin: string) => ({
      sent: await sendOverdueReminders(origin),
      exports: await runWaitingExports(origin),
      messages: await sendDueMessageEmails(origin),
    }),
  },
  hatchery: {
    label: "Hatchery reminders",
    schedule: "Daily, 16:00 Lagos",
    run: async (origin: string) => ({ sent: await sendHatcheryReminders(origin) }),
  },
  "log-reminders": {
    label: "Daily log and weekly count reminders on phones",
    schedule: "Hourly, at 5 past",
    // And on the farm's count day, the weekly store count (Phase 14).
    run: async () => ({ reached: await sendLogReminders(), counts: await sendCountReminders() }),
  },
  forecast: {
    label: "Forecast snapshots",
    schedule: "Monthly, 1st at 02:00 Lagos",
    run: async () => ({ saved: await takeAllSnapshots(today()) }),
  },
  weekly: {
    label: "The farm's week by email",
    schedule: "Mondays, 07:00 Lagos",
    run: async (origin: string) => ({ sent: await sendWeeklySummaries(origin) }),
  },
  monthly: {
    label: "Monthly summaries",
    schedule: "Monthly, 1st at 08:00 Lagos",
    run: async (origin: string) => ({ sent: await sendMonthlySummaries(origin) }),
  },
} satisfies Record<string, { label: string; schedule: string; run: (origin: string) => Promise<unknown> }>;

export type JobKey = keyof typeof JOBS;
export const JOB_KEYS = Object.keys(JOBS) as JobKey[];
export const isJob = (key: unknown): key is JobKey => typeof key === "string" && key in JOBS;

/** Runs a job and records the run; what it returned, or its error thrown on after it's recorded. */
export const runJob = async (job: JobKey, options: Parameters<typeof runJobOutcome>[1] = {}) =>
  (await runJobOutcome(job, options)).result;

/**
 * Runs a job and records the run: what it returned, how many businesses it went through, the ones it
 * failed for, and whether it stopped short (`more`). Its error is thrown on after it's recorded.
 */
export async function runJobOutcome(
  job: JobKey,
  {
    origin = appOrigin(),
    trigger = "schedule",
    byName = "",
    hop = 0,
    budgetMs = jobBudgetMs(),
  }: { origin?: string; trigger?: "schedule" | "console"; byName?: string; hop?: number; budgetMs?: number } = {},
) {
  await connectDb();
  const run = await JobRunModel.create({ job, trigger, byName, startedAt: new Date(), hop });
  try {
    const run_: (origin: string) => Promise<unknown> = JOBS[job].run;
    const { result, state } = await asJobRun(job, budgetMs, () => runAs(SCHEDULE, () => run_(origin)));
    // A business it failed for doesn't stop the rest, but the run says so (Operations shows it).
    const failed = state.failures.length;
    await JobRunModel.updateOne(
      { _id: run._id },
      {
        $set: {
          endedAt: new Date(),
          ok: failed === 0,
          result,
          businesses: state.businesses,
          failures: state.failures.slice(0, FAILURES_KEPT),
          more: state.more,
          error: failed
            ? `Failed for ${failed} business${failed === 1 ? "" : "es"}: ${state.failures
                .slice(0, 3)
                .map((f) => `${f.businessId} (${f.error})`)
                .join("; ")}${failed > 3 ? "; …" : ""}`
            : "",
        },
      },
    );
    return { result, more: state.more, failures: failed, businesses: state.businesses };
  } catch (error) {
    await JobRunModel.updateOne(
      { _id: run._id },
      { $set: { endedAt: new Date(), ok: false, error: (error as Error).message } },
    );
    throw error;
  }
}

/**
 * A cron route for a job: only Vercel's cron (CRON_SECRET) may start it; the run is recorded. A run
 * that stopped short of the time limit calls its own route again (`?hop=`), with the same secret,
 * after answering, so a job across many businesses finishes the same day on a daily-only schedule.
 */
export const cronRoute = (job: JobKey) =>
  async function GET(request: Request) {
    if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const url = new URL(request.url);
    const hop = Math.max(0, Number(url.searchParams.get("hop")) || 0);
    const outcome = await runJobOutcome(job, { origin: url.origin, hop });
    if (outcome.more && hop < MAX_HOPS) {
      const next = new URL(url);
      next.searchParams.set("hop", String(hop + 1));
      waitUntil(
        fetch(next, { headers: { authorization: request.headers.get("authorization") ?? "" } }).catch((error) =>
          console.error(`[jobs] ${job}: starting its follow-up`, error),
        ),
      );
    }
    // The job's own answer, as before; whether it carries on, in a header.
    return NextResponse.json(outcome.result, { headers: { "X-Job-More": outcome.more ? "1" : "0" } });
  };

export type JobView = {
  key: JobKey;
  label: string;
  schedule: string;
  last: {
    at: string;
    ok: boolean | null;
    seconds: number | null;
    trigger: string;
    byName: string;
    error: string;
    result: unknown;
    /** It stopped short and carries on (a follow-up, or the next run that day). */
    continues: boolean;
    businesses: number;
  } | null;
  lastFailure: { at: string; error: string } | null;
  /** Of the last 30 runs, how many failed. */
  failures: number;
};

/** Every job with its last run, its last failure and how often it failed lately. */
export async function jobsView(): Promise<JobView[]> {
  await connectDb();
  return Promise.all(
    JOB_KEYS.map(async (key) => {
      const runs = await JobRunModel.find({ job: key }).sort({ startedAt: -1 }).limit(30).lean();
      const last = runs[0];
      const failed = runs.find((r) => r.ok === false);
      return {
        key,
        label: JOBS[key].label,
        schedule: JOBS[key].schedule,
        last: last
          ? {
              at: last.startedAt.toISOString(),
              ok: last.ok ?? null,
              seconds: last.endedAt ? Math.round((last.endedAt.getTime() - last.startedAt.getTime()) / 100) / 10 : null,
              trigger: last.trigger,
              byName: last.byName,
              error: last.error,
              result: last.result,
              continues: !!last.more,
              businesses: last.businesses ?? 0,
            }
          : null,
        lastFailure: failed ? { at: failed.startedAt.toISOString(), error: failed.error } : null,
        failures: runs.filter((r) => r.ok === false).length,
      };
    }),
  );
}
