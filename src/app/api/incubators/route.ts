import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { createIncubator } from "@/lib/hatchery/service";

/** Adds an incubator. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("batch.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createIncubator(actor, body), { status: 201 });
});
