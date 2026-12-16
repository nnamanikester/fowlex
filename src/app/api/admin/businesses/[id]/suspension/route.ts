import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { restoreBusiness, suspendBusiness } from "@/lib/admin/suspension";
import { HttpError } from "@/lib/auth/guard";

/** Suspends or restores a business (business.suspend): `{ action: "suspend" | "restore", reason }`. */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/suspension">) => {
    await requireAdminPermission("business.suspend");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { id } = await params;
    if (body.action === "suspend") return NextResponse.json(await suspendBusiness(id, body));
    if (body.action === "restore") return NextResponse.json(await restoreBusiness(id, body));
    throw new HttpError(400, "invalid", "Choose suspend or restore.", "action");
  },
);
