import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { addFarm, listFarms } from "@/lib/farms/manage";

/** The business's farms, closed ones too (owners). */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("settings.manage");
  return NextResponse.json(await listFarms(actor.businessId));
});

/** Adds a farm to the business (owners). */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await addFarm(actor, body), { status: 201 });
});
