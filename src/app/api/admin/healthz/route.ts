import { connection } from "next/server";

import { healthResponse } from "@/lib/observability/health";

/**
 * The console's own uptime check (admin.…/api/healthz, served from here by src/proxy.ts), so the
 * monitor watches the console's host too. No sign-in; it says only up or down.
 */
export async function GET() {
  await connection();
  return healthResponse();
}
