import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { cancelSubscription, resumeSubscription } from "@/lib/billing/cancel";

/** Cancels at the period's end: full use until then, then read-only with everything kept. Owners. */
export const POST = apiRoute(async () => {
  const actor = await requirePermission("settings.manage");
  return NextResponse.json(await cancelSubscription(actor));
});

/** Takes a cancellation back before the period ends. Owners. */
export const DELETE = apiRoute(async () => {
  const actor = await requirePermission("settings.manage");
  await resumeSubscription(actor);
  return NextResponse.json({ ok: true });
});
