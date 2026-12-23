import { cronRoute } from "@/lib/operations/jobs";

/** Vercel's cron (vercel.json, Mondays), with CRON_SECRET: the job "weekly" (src/lib/operations/jobs.ts), its run recorded. */
export const GET = cronRoute("weekly");
