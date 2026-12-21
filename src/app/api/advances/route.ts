import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { pageAsk } from "@/lib/paging";
import { createAdvance, listAdvances } from "@/lib/people/advances";

/** A page of the farm's advances, or one person's (`?employeeId=`), newest first. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("people.read");
  await requireFeature("payroll");
  const params = new URL(request.url).searchParams;
  const employeeId = params.get("employeeId") ?? undefined;
  return NextResponse.json(await listAdvances(actor.businessId, pageAsk(params), { employeeId }));
});

/** Gives someone an advance, recorded as a labour expense. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("people.write");
  await requireFeature("payroll");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createAdvance(actor, body), { status: 201 });
});
