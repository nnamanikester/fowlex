import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { cancelPendingChange, changePlan, previewChange } from "@/lib/billing/changes";

/**
 * Changes plan, farms or monthly/yearly on a running subscription: `{ plan, interval, farms,
 * closeFarmIds?, preview? }`. With `preview: true`, answers what it would do (the charge now, or the
 * day it switches and what switches off) and changes nothing. Otherwise answers `{ done }`, or
 * `{ url }` to pay the difference at Paystack's checkout. Owners.
 */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (body.preview === true) return NextResponse.json({ preview: await previewChange(actor, body) });
  return NextResponse.json(await changePlan(actor, body, new URL(request.url).origin));
});

/** Takes back a change waiting for the renewal. Owners. */
export const DELETE = apiRoute(async () => {
  const actor = await requirePermission("settings.manage");
  await cancelPendingChange(actor);
  return NextResponse.json({ ok: true });
});
