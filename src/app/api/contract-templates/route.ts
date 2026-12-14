import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { createTemplate, listTemplates } from "@/lib/contracts/service";

/** Terms kept to start contracts from. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("contract.read");
  await requireFeature("contracts");
  return NextResponse.json(await listTemplates(actor.businessId));
});

export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("contract.write");
  await requireFeature("contracts");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createTemplate(actor, body), { status: 201 });
});
