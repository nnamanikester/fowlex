import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { withdrawalDesk } from "@/lib/wallets/withdrawal-desk";
import { pageAsk } from "@/lib/paging";

/** The Withdrawals desk: one page of a view (`view`, `q`, `page`, `size`), counts and the strip. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("payments.read");
  const p = new URL(request.url).searchParams;
  return NextResponse.json(
    await withdrawalDesk({
      view: p.get("view") ?? undefined,
      q: p.get("q") ?? "",
      ...pageAsk(p, { size: 25 }),
    }),
  );
});
