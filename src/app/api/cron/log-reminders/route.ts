import { cronRoute } from "@/lib/operations/jobs";

/**
 * Hourly, from GitHub Actions (.github/workflows/log-reminders.yml: Vercel Hobby's cron runs once a
 * day), with CRON_SECRET: the job "log-reminders" (src/lib/operations/jobs.ts), its run recorded.
 */
export const GET = cronRoute("log-reminders");
