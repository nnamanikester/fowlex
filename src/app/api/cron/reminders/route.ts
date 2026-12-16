import { cronRoute } from "@/lib/operations/jobs";

/** Vercel's cron (vercel.json), with CRON_SECRET: the job "reminders" (src/lib/operations/jobs.ts), its run recorded. */
export const GET = cronRoute("reminders");
