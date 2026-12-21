import { NextResponse } from "next/server";

import { saveFeatures, saveSection } from "@/lib/admin/console-settings";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { HttpError } from "@/lib/auth/guard";
import { bodyOf } from "@/lib/request-body";

/**
 * Saves one section, Company and tax, Billing or Features (Fowlex-wide switches): `{ values,
 * reason }`, audited. Answers with the page.
 */
export const PATCH = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/settings/sections/[section]">) => {
    await requireAdminPermission("plans.edit");
    const { section } = await params;
    if (section === "features") return NextResponse.json(await saveFeatures(await bodyOf(request)));
    if (section !== "company" && section !== "billing") throw new HttpError(404, "not_found", "No such section.");
    return NextResponse.json(await saveSection(section, await bodyOf(request)));
  },
);
