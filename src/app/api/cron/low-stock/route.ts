import { cronRoute } from "@/lib/operations/jobs";

/** Vercel's cron (vercel.json), with CRON_SECRET: the job "low-stock" (src/lib/operations/jobs.ts), its run recorded. */
export const GET = cronRoute("low-stock");
