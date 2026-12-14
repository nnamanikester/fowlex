import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { updateBrand } from "@/lib/settings/service";

/** Saves the business's colours (owners only). Answers with what was saved, or the first field error. */
export const PATCH = apiRoute(async (request: Request) => {
  const actor = await requirePermission("settings.manage");
  await requireFeature("branding");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await updateBrand(actor, body));
});
