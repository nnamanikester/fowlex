import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createMacro, listMacros } from "@/lib/help/support-desk";
import { pageAsk } from "@/lib/paging";
import { bodyOf } from "@/lib/request-body";

/** A page of the team's saved replies, the most used first (`?q=` in the title), with the total. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(await listMacros({ q: p.get("q") ?? "", ...pageAsk(p) }));
});

/** Adds one: `{ title, body }`, audited. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  return NextResponse.json({ macro: await createMacro(await bodyOf(request)) }, { status: 201 });
});
