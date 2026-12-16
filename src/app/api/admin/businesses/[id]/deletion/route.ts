import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { requestDeletion } from "@/lib/admin/suspension";
import { changeDeletion } from "@/lib/billing/retention";

/**
 * What staff do with a business's data deletion: `{ action: "request" | "stop" | "pause" |
 * "resume" | "confirm", reason, confirmName? }`. Requesting (with the name typed; it waits 30
 * days), stopping and confirming need data.delete, pausing and resuming business.suspend (checked
 * with the change, which is audited with its reason).
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/deletion">) => {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { id } = await params;
    if (body.action === "request") {
      await requireAdminPermission("data.delete");
      return NextResponse.json(await requestDeletion(id, body), { status: 201 });
    }
    await requireAdmin();
    return NextResponse.json(await changeDeletion(id, body));
  },
);
