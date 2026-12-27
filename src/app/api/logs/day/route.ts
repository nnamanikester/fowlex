import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { today } from "@/lib/dates";
import { farmDayOn, saveFarmDay } from "@/lib/logs/farm-day";

/** The farm's day on `?date=` (today when left out), as saved, or `{ day: null }` when not logged yet. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("log.write");
  const date = new URL(request.url).searchParams.get("date") ?? today();
  return NextResponse.json({ day: await farmDayOn(actor.farmId, date) });
});

/**
 * Saves the farm's day: every batch with birds, at once. Sent again (same `requestId`), the saved
 * day comes back with 200; with the `version` it was opened at, it changes the saved day.
 */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("log.write");
  const { requestId, version, ...body } = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { day, created } = await saveFarmDay(actor, body, {
    requestId: typeof requestId === "string" ? requestId : undefined,
    version,
  });
  return NextResponse.json(day, { status: created ? 201 : 200 });
});
