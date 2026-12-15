import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { platformSettings, savePlatformSettings } from "@/lib/billing/platform";

/** Fowlex's billing settings: VAT, the company's details on invoices, the grace days. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("plans.edit");
  return NextResponse.json({ settings: await platformSettings() });
});

/** Saves them: `{ settings, reason }`. */
export const PATCH = adminRoute(async (request: Request) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json({ settings: await savePlatformSettings(body) });
});
