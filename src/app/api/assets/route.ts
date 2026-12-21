import { NextResponse } from "next/server";

import { addEquipment } from "@/lib/assets/add";
import { pageAssets } from "@/lib/assets/service";
import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";

/** The farm's equipment, with book values, a page at a time (`?page=`, `?size=`), and what it all comes to. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.read");
  return NextResponse.json(await pageAssets(actor.businessId, pageAsk(new URL(request.url).searchParams)));
});

/** Adds equipment the farm already has, with the purchase that paid for it. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await addEquipment(actor, body), { status: 201 });
});
