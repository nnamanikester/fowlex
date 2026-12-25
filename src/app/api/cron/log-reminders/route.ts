import { cronRoute } from "@/lib/operations/jobs";

/** Vercel's cron (vercel.json, hourly: Vercel Pro), with CRON_SECRET: the job "log-reminders" (src/lib/operations/jobs.ts), its run recorded. */
export const GET = cronRoute("log-reminders");
