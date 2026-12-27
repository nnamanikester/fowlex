import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { createHouse, listHouses } from "@/lib/houses/service";

/** The farm's houses (to find one already there for something added on a phone with no signal). */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("batch.read");
  return NextResponse.json(await listHouses(actor.farmId));
});

/** Adds a house (owners: houses are farm settings). */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await createHouse(actor, body), { status: 201 });
});
