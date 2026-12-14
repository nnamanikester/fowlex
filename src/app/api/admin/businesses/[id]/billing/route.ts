import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { businessBilling } from "@/lib/billing/console";

/** A business's subscription, the price it pays now, and its deals. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/billing">) => {
    await requireAdminPermission("businesses.read");
    return NextResponse.json(await businessBilling((await params).id));
  },
);
