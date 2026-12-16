import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { addToRollout, removeFromRollout, rolloutOf } from "@/lib/operations/service";

type Context = RouteContext<"/api/admin/operations/rollouts/[key]">;
const bodyOf = async (request: Request) => ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

/** The businesses a feature is switched on for beyond their plans (operations.read). */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("operations.read");
  return NextResponse.json({ businesses: await rolloutOf((await params).key) });
});

/**
 * Switches it on for some businesses first (`{ businessIds, reason, endsAt? }`), as a feature
 * override each (operations.run, and features.override with the change). Audited, with the reason.
 */
export const POST = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("operations.run");
  return NextResponse.json({ businesses: await addToRollout((await params).key, await bodyOf(request)) });
});

/** Takes one business out (`{ businessId, reason }`); its plan decides again. */
export const DELETE = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("operations.run");
  const body = await bodyOf(request);
  return NextResponse.json({
    businesses: await removeFromRollout((await params).key, String(body.businessId ?? ""), body),
  });
});
