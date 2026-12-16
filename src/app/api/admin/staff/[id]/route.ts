import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { changeRole, setStatus, staffDetail } from "@/lib/admin/staff";
import { HttpError } from "@/lib/auth/guard";

/** One member of staff: who, what their role lets them do, and their latest actions (staff.manage). */
export const GET = adminRoute(async (_request: Request, { params }: RouteContext<"/api/admin/staff/[id]">) => {
  await requireAdminPermission("staff.manage");
  return NextResponse.json({ member: await staffDetail((await params).id) });
});

/** Changes one member of staff: `{ role }`, or `{ status: "active" | "disabled" }`. */
export const PATCH = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/staff/[id]">) => {
  await requireAdminPermission("staff.manage");
  const { id } = await params;
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if ("role" in body) await changeRole(id, body.role);
  else if ("status" in body) await setStatus(id, body.status);
  else throw new HttpError(400, "invalid", "Say what to change.");
  return new NextResponse(null, { status: 204 });
});
