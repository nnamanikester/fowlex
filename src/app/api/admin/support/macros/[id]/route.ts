import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { deleteMacro, updateMacro, useMacro } from "@/lib/help/support-desk";
import { bodyOf } from "@/lib/request-body";

type Context = RouteContext<"/api/admin/support/macros/[id]">;

/** Fills one in for a message: `{ ticketId }`, its blanks replaced; counted as used. */
export const POST = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  const body = await bodyOf(request);
  return NextResponse.json(await useMacro((await params).id, String(body.ticketId ?? "")));
});

/** Changes one: `{ title, body }`, audited. */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ macro: await updateMacro((await params).id, await bodyOf(request)) });
});

/** Removes one, audited. */
export const DELETE = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("support.reply");
  await deleteMacro((await params).id);
  return new NextResponse(null, { status: 204 });
});
