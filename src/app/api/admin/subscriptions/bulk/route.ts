import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { bulkChange } from "@/lib/billing/desk";

/**
 * One change to many subscriptions (subscription.change): `{ action: "extend_trial", days }` or
 * `{ action: "move_charge", date }`, with `businessIds` and a `reason`. Each is audited on its own.
 */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("subscription.change");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await bulkChange(body));
});
