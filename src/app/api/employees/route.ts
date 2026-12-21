import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { createEmployee, pageEmployees } from "@/lib/people/service";

/** A page of the farm's people: those working here, A to Z, and those who left too with `?left=1`. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("people.read");
  const params = new URL(request.url).searchParams;
  return NextResponse.json(
    await pageEmployees(actor.businessId, pageAsk(params), { left: params.get("left") === "1" }),
  );
});

/** Adds someone who works on the farm. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("people.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createEmployee(actor, body), { status: 201 });
});
