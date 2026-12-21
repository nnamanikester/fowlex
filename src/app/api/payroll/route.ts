import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { pageAsk } from "@/lib/paging";
import { listRuns, startRun } from "@/lib/payroll/service";

/** A page of the farm's payroll runs, newest month first. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("payroll.read");
  await requireFeature("payroll");
  return NextResponse.json(await listRuns(actor.businessId, pageAsk(new URL(request.url).searchParams)));
});

/** Starts working out a month's pay (`period`, this month if left out). */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("people.write");
  await requireFeature("payroll");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await startRun(actor, body), { status: 201 });
});
