import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { transferByLink } from "@/lib/collections/service";
import { ipOf, limit, RULES } from "@/lib/rate-limit";

/** A bank account for this invoice only, to pay by transfer. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/public/pay/[token]/transfer">) => {
  await limit(RULES.payStartIp, ipOf(request));
  return NextResponse.json(await transferByLink((await context.params).token), { status: 201 });
});
