import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { FLOW_OPTIONS, optionsKind } from "@/lib/flows/options";

/** What a flow opened from anywhere starts from (`expense`, `invoice`, `contract`), for the flow host. */
export const GET = apiRoute(async (request: Request, context: RouteContext<"/api/flows/[kind]">) => {
  const kind = optionsKind((await context.params).kind);
  const actor = await requirePermission(FLOW_OPTIONS[kind].permission);
  return NextResponse.json(await FLOW_OPTIONS[kind].load(actor, new URL(request.url).searchParams));
});
