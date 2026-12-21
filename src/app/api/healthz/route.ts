import { connection } from "next/server";

import { healthResponse } from "@/lib/observability/health";

/** For the uptime monitor (docs/operations.md): is Fowlex up, and its database answering. No sign-in. */
export async function GET() {
  await connection();
  return healthResponse();
}
