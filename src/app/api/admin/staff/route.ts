import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { inviteStaff, listStaff } from "@/lib/admin/staff";

/** Fowlex's staff, for the Staff page. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("staff.manage");
  return NextResponse.json({ staff: await listStaff() });
});

/** Adds someone to the staff: `{ name, email, role }`. Answers their one-time password, once. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("staff.manage");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const made = await inviteStaff(body);
  return NextResponse.json(made, { status: 201, headers: { "Cache-Control": "no-store" } });
});
