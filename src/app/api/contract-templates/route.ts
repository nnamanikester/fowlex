import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { createTemplate, pageTemplates } from "@/lib/contracts/service";
import { pageAsk } from "@/lib/paging";

/** A page of the terms kept to start contracts from, A to Z (`?page=`, `?size=`). */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.read");
  await requireFeature("contracts");
  const ask = pageAsk(new URL(request.url).searchParams);
  return NextResponse.json(await pageTemplates(actor.businessId, ask));
});

export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.write");
  await requireFeature("contracts");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createTemplate(actor, body), { status: 201 });
});
