import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { inviteStaff, listStaff } from "@/lib/admin/staff";
import { pageAsk } from "@/lib/paging";

/** A page of Fowlex's staff for the Staff page (`?q=` a name or email), with the total. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("staff.manage");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(await listStaff({ q: p.get("q") ?? "", ...pageAsk(p) }));
});

/** Adds someone to the staff: `{ name, email, role }`. Answers their one-time password, once. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("staff.manage");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const made = await inviteStaff(body);
  return NextResponse.json(made, { status: 201, headers: { "Cache-Control": "no-store" } });
});
