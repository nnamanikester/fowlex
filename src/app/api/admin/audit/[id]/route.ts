import { NextResponse } from "next/server";

import { auditDetail } from "@/lib/admin/audit-search";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/** One row of the admin audit log in full: before and after, and what else its request did. */
export const GET = adminRoute(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireAdminPermission("audit.read");
  return NextResponse.json({ row: await auditDetail((await params).id) });
});
