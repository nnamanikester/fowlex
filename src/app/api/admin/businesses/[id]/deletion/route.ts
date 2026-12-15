import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { changeDeletion } from "@/lib/billing/retention";

/**
 * What staff do with a business's data deletion: `{ action: "stop" | "pause" | "resume" |
 * "confirm", reason, confirmName? }`. Stopping and confirming need data.delete, pausing and
 * resuming business.suspend (checked with the change, which is audited with its reason).
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/deletion">) => {
    await requireAdmin();
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return NextResponse.json(await changeDeletion((await params).id, body));
  },
);
