import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { listSupport } from "@/lib/help/support-admin";

/** The Support inbox: `?status=open|waiting|resolved&q=words`. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("support.reply");
  const params = new URL(request.url).searchParams;
  return NextResponse.json({ requests: await listSupport({ status: params.get("status"), q: params.get("q") }) });
});
