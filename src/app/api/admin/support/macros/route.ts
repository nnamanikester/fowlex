import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createMacro, listMacros } from "@/lib/help/support-desk";
import { bodyOf } from "@/lib/request-body";

/** The team's saved replies, the most used first. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ macros: await listMacros() });
});

/** Adds one: `{ title, body }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ macro: await createMacro(await bodyOf(request)) }, { status: 201 });
});
