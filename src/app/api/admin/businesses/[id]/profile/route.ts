import { NextResponse } from "next/server";

import { businessProfile } from "@/lib/admin/business-profile";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/** Everything about one business beyond its billing: farms, people, usage, wallet, support, notes, invoices. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/profile">) => {
    await requireAdminPermission("businesses.read");
    return NextResponse.json(await businessProfile((await params).id));
  },
);
