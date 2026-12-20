import "server-only";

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
import { runWaitingExports } from "@/lib/exports/service";
import { sendOverdueReminders } from "@/lib/invoices/reminders";
import { runRecurring } from "@/lib/recurring/service";
import { settleWallets } from "@/lib/wallets/jobs";
import { reconcileTreasury } from "@/lib/wallets/reconcile";
import { syncTreasury } from "@/lib/wallets/treasury";
import { JobRunModel } from "@/models/job-run";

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
    schedule: "Daily, 05:15 Lagos",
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
    label: "Overdue invoice reminders, and waiting exports",
    schedule: "Daily, 09:00 Lagos",
    // Also builds any "Export everything" whose background run never finished.
    run: async (origin: string) => ({
      sent: await sendOverdueReminders(origin),
      exports: await runWaitingExports(origin),
    }),
  },
  hatchery: {
    label: "Hatchery reminders",
    schedule: "Daily, 16:00 Lagos",
    run: async (origin: string) => ({ sent: await sendHatcheryReminders(origin) }),
  },
  forecast: {
    label: "Forecast snapshots",
    schedule: "Monthly, 1st at 02:00 Lagos",
    run: async () => ({ saved: await takeAllSnapshots(today()) }),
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
export async function runJob(
  job: JobKey,
  {
    origin = appOrigin(),
    trigger = "schedule",
    byName = "",
  }: { origin?: string; trigger?: "schedule" | "console"; byName?: string } = {},
) {
  await connectDb();
  const run = await JobRunModel.create({ job, trigger, byName, startedAt: new Date() });
  try {
    const run_: (origin: string) => Promise<unknown> = JOBS[job].run;
    const result = await runAs(SCHEDULE, () => run_(origin));
    await JobRunModel.updateOne({ _id: run._id }, { $set: { endedAt: new Date(), ok: true, result } });
    return result;
  } catch (error) {
    await JobRunModel.updateOne(
      { _id: run._id },
      { $set: { endedAt: new Date(), ok: false, error: (error as Error).message } },
    );
    throw error;
  }
}

/** A cron route for a job: only Vercel's cron (CRON_SECRET) may start it; the run is recorded. */
export const cronRoute = (job: JobKey) =>
  async function GET(request: Request) {
    if (!fromCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    return NextResponse.json(await runJob(job, { origin: new URL(request.url).origin }));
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
            }
          : null,
        lastFailure: failed ? { at: failed.startedAt.toISOString(), error: failed.error } : null,
        failures: runs.filter((r) => r.ok === false).length,
      };
    }),
  );
}
