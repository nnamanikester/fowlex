import { NextResponse } from "next/server";

import { addNote } from "@/lib/admin/business-profile";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/** A private note on a business (notes.write): only Fowlex's staff ever see it. */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/notes">) => {
    await requireAdminPermission("notes.write");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ note: await addNote((await params).id, body) }, { status: 201 });
  },
);
